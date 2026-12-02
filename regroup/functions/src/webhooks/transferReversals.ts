/**
 * Pull rent back from a house when it's refunded or disputed, and give it back
 * when a dispute is won.
 *
 * Rent is a destination charge: the house's Connect account receives the
 * charge as a transfer, and the platform takes its application fee. Stripe
 * debits a refund or a dispute from the PLATFORM balance and, by default,
 * leaves the transfer alone. Without reversing it, the house keeps rent it no
 * longer earned and the platform carries the loss. Refunds are issued from the
 * Stripe Dashboard, so this runs from the webhook, not from a refund call.
 *
 * Amount: the house gives back the refunded or disputed rent less only the
 * platform margin on it, so it bears Stripe's processing cost and the platform
 * comes out at zero (owner decision 2026-11-29; houseShare.ts). A charge with
 * no recorded margin keeps the earlier rule, the house's net share. Each is a
 * single exact reversal, so a won dispute can return precisely what was taken.
 *
 * Exactly once: Stripe idempotency keys expire after 24 hours, and a later
 * refund event on the same charge re-scans earlier refunds. Each reversal
 * therefore carries the refund or dispute id in its metadata, and existing
 * reversals are checked before creating one. Idempotency keys still guard
 * concurrent retries of the same event.
 *
 * Stripe errors propagate, so the webhook releases the event for retry. The one
 * exception is a charge lookup that answers resource_missing for an event that
 * belongs to a connected account or to the other Stripe mode: that event was never
 * ours to act on, so it is acknowledged (see retrieveChargeOrNull).
 */
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isResourceMissing } from '../util/stripe';
import { houseNetShare, houseShareOf, platformMarginOf, refundShareThrough } from './houseShare';
import { paybackTransfers, refundDidFail, reversalsOn, reverseFromPaybacks } from './refundPayback';

/** Dispute statuses in which Stripe has taken the disputed money from the platform. */
const FUNDS_WITHDRAWN: ReadonlySet<Stripe.Dispute.Status> = new Set([
  'needs_response',
  'under_review',
  'lost',
]);

function transferIdOf(charge: Stripe.Charge): string | null {
  const t = charge.transfer;
  return typeof t === 'string' ? t : (t?.id ?? null);
}

function chargeIdOf(dispute: Stripe.Dispute): string | null {
  return typeof dispute.charge === 'string' ? dispute.charge : (dispute.charge?.id ?? null);
}

async function existingReversals(
  stripe: Stripe,
  transferId: string,
): Promise<Stripe.TransferReversal[]> {
  return (await stripe.transfers.listReversals(transferId, { limit: 100 })).data;
}

/** What the webhook knows about the event that triggered a reversal step. */
export interface EventContext {
  eventId: string;
  eventType: string;
  /** event.account: set when a connected-account event reached the platform handler. */
  account?: string | null;
  /** event.livemode, when Stripe sent it. Absent is treated as same-mode. */
  livemode?: boolean;
  /**
   * deployedStripeMode() === 'live': true unless the deployed key is a test key
   * (an unset or unrecognised key counts as live).
   */
  deployedLivemode: boolean;
  /** event.created (epoch seconds), when the webhook knows it. */
  eventCreated?: number;
}

/**
 * Retrieves the charge a refund or dispute event points at.
 *
 * resource_missing is acknowledged (null) only when the event was never ours to
 * act on: it carries a connected-account id, or it carries a livemode that
 * differs from the deployed mode. verifyStripeWebhook already rejects
 * other-mode events, so that second branch is defence in depth; don't relax
 * the verifier on the strength of it. Otherwise it is rethrown after an error log.
 * A signed, same-mode platform event whose charge the key cannot see means a
 * wrong key or account, and acknowledging would mark the event done and drop
 * the reversal for good; a 500 lets Stripe retry until that is fixed.
 *
 * Scoped to this one lookup on purpose: resource_missing from any later call (a
 * stale transfer, a deleted destination) also propagates.
 */
export async function retrieveChargeOrNull(
  stripe: Stripe,
  chargeId: string,
  ctx: EventContext,
): Promise<Stripe.Charge | null> {
  try {
    return await stripe.charges.retrieve(chargeId);
  } catch (err) {
    if (!isResourceMissing(err)) throw err;
    const otherMode = ctx.livemode !== undefined && ctx.livemode !== ctx.deployedLivemode;
    if (ctx.account || otherMode) {
      // warn, not info: this skips a reversal on a money path.
      logger.warn('transferReversals: charge not found in Stripe, event not ours; ignoring', {
        eventId: ctx.eventId,
        eventType: ctx.eventType,
        chargeId,
        account: ctx.account ?? null,
        reason: ctx.account ? 'connected-account' : 'other-mode',
      });
      return null;
    }
    logger.error('transferReversals: charge not found for a same-mode platform event', {
      eventId: ctx.eventId,
      eventType: ctx.eventType,
      chargeId,
    });
    throw err;
  }
}

/** Reversible amount left on the transfer, so a reversal can't overshoot. */
async function remainingOnTransfer(stripe: Stripe, transferId: string): Promise<Stripe.Transfer> {
  return stripe.transfers.retrieve(transferId);
}

/**
 * Reverse the house's net share of every settled refund on a charge that
 * hasn't already been reversed. Returns how many reversals were created.
 */
export async function reverseTransfersForRefunds(
  stripe: Stripe,
  chargeId: string,
  ctx: EventContext,
): Promise<number> {
  const charge = await retrieveChargeOrNull(stripe, chargeId, ctx);
  if (!charge) return 0;
  const transferId = transferIdOf(charge);
  if (!transferId) {
    logger.info(
      'transferReversals: refunded charge has no transfer to a house; nothing to reverse',
      {
        chargeId,
      },
    );
    return 0;
  }

  // Pending refunds can still fail, returning the money to the platform;
  // charge.refund.updated brings them back here once they settle. A refund
  // made with reverse_transfer (e.g. ticked in the Dashboard) was already
  // pulled back by Stripe. Oldest first, so the running totals are stable.
  const listed = (await stripe.refunds.list({ charge: chargeId, limit: 100 })).data;
  const refunds = listed
    .filter((r) => r.status === 'succeeded' && !r.transfer_reversal)
    .sort((a, b) => (a.created ?? 0) - (b.created ?? 0) || a.id.localeCompare(b.id));
  const succeeded = new Set(refunds.map((r) => r.id));
  // Only a charge with a failed refund can have paybacks (refundPayback.ts):
  // their reversals count, and they can cover what the transfer no longer holds.
  const paybacks = listed.some((r) => refundDidFail(r.status))
    ? await paybackTransfers(stripe, chargeId)
    : [];
  const reversedByRefund = new Map<string, number>();
  for (const r of await reversalsOn(stripe, [transferId, ...paybacks.map((p) => p.id)])) {
    const id = r.metadata?.refundId;
    if (!id) continue;
    reversedByRefund.set(id, (reversedByRefund.get(id) ?? 0) + r.amount);
    // A refund that failed after its reversal is paid back to the house by
    // refund.failed (refundFailure.ts); its reversal stays. Ids only.
    if (!succeeded.has(id)) {
      logger.warn('transferReversals: reversal for a refund that is no longer succeeded', {
        chargeId,
        refundId: id,
        reversalId: r.id,
      });
    }
  }

  // With a recorded margin, each new reversal is the share of everything
  // refunded so far less what those refunds already took. Only refunds still
  // succeeded count on both sides, so a reversal left by a refund that later
  // failed doesn't lower what the next refund takes.
  const byMargin = platformMarginOf(charge) !== null;
  let refundedSoFar = 0;
  let reversedSoFar = 0;
  for (const r of refunds) {
    if (!reversedByRefund.has(r.id)) continue;
    refundedSoFar += r.amount;
    reversedSoFar += reversedByRefund.get(r.id) ?? 0;
  }

  let created = 0;
  for (const refund of refunds) {
    if (reversedByRefund.has(refund.id)) continue;
    refundedSoFar += refund.amount;
    const wanted = byMargin
      ? refundShareThrough(refundedSoFar, charge) - reversedSoFar
      : houseNetShare(refund.amount, charge);

    const transfer = await remainingOnTransfer(stripe, transferId);
    const amount = Math.min(wanted, transfer.amount - transfer.amount_reversed);
    let reversed = 0;
    if (amount > 0) {
      const reversal = await stripe.transfers.createReversal(
        transferId,
        { amount, metadata: { reason: 'refund', refundId: refund.id, chargeId } },
        { idempotencyKey: `refund-reversal-${refund.id}` },
      );
      reversed += reversal.amount;
      logger.info('transferReversals: reversed house share of a refund', {
        chargeId,
        refundId: refund.id,
        reversalId: reversal.id,
        amount,
      });
    }
    // A failed refund's reversal stays on the transfer, and its payback holds
    // that money now: a refund made again takes the rest from there.
    if (wanted > reversed && paybacks.length > 0) {
      reversed += await reverseFromPaybacks(stripe, paybacks, wanted - reversed, {
        refundId: refund.id,
        chargeId,
      });
    }
    if (reversed <= 0) continue;
    reversedSoFar += reversed;
    created += 1;
  }
  return created;
}

/**
 * Pull the house's share of a dispute (houseShareOf) once Stripe has taken the money.
 *
 * Refunds and disputes don't count each other's reversals, by design: when a
 * charge is both refunded and lost to a chargeback, the platform has paid the
 * rent out twice, so the second path takes whatever the first left on the
 * transfer, margin included. The transfer remainder is the cap.
 * Inquiries (`warning_*`) and `prevented` disputes take nothing, so nothing is
 * pulled. Returns true when a reversal was created.
 */
export async function reverseTransferForDispute(
  stripe: Stripe,
  dispute: Stripe.Dispute,
  ctx: EventContext,
): Promise<boolean> {
  if (!FUNDS_WITHDRAWN.has(dispute.status)) return false;

  const chargeId = chargeIdOf(dispute);
  if (!chargeId) return false;
  const charge = await retrieveChargeOrNull(stripe, chargeId, ctx);
  if (!charge) return false;
  const transferId = transferIdOf(charge);
  if (!transferId) {
    logger.info(
      'transferReversals: disputed charge has no transfer to a house; nothing to reverse',
      {
        chargeId,
        disputeId: dispute.id,
      },
    );
    return false;
  }

  const reversals = await existingReversals(stripe, transferId);
  if (reversals.some((r) => r.metadata?.disputeId === dispute.id)) return false;

  const transfer = await remainingOnTransfer(stripe, transferId);
  const amount = Math.min(
    houseShareOf(dispute.amount, charge),
    transfer.amount - transfer.amount_reversed,
  );
  if (amount <= 0) return false;

  const reversal = await stripe.transfers.createReversal(
    transferId,
    { amount, metadata: { reason: 'dispute', disputeId: dispute.id, chargeId } },
    { idempotencyKey: `dispute-reversal-${dispute.id}` },
  );
  logger.info('transferReversals: reversed house share of a dispute', {
    chargeId,
    disputeId: dispute.id,
    reversalId: reversal.id,
    amount,
  });
  return true;
}

/**
 * When a dispute is won, Stripe returns the money to the platform; transfer
 * exactly what the dispute reversal took back to the same house. Returns the
 * cents paid back for this dispute, now or by an earlier delivery (0 when
 * nothing was or could be: no reversal, or no destination).
 */
export async function restoreTransferAfterWonDispute(
  stripe: Stripe,
  dispute: Stripe.Dispute,
  ctx: EventContext,
): Promise<number> {
  if (dispute.status !== 'won') return 0;

  const chargeId = chargeIdOf(dispute);
  if (!chargeId) return 0;
  const charge = await retrieveChargeOrNull(stripe, chargeId, ctx);
  if (!charge) return 0;
  const transferId = transferIdOf(charge);
  if (!transferId) return 0;

  const reversal = (await existingReversals(stripe, transferId)).find(
    (r) => r.metadata?.disputeId === dispute.id,
  );
  if (!reversal) {
    logger.info('transferReversals: won dispute had no reversal to restore', {
      chargeId,
      disputeId: dispute.id,
    });
    return 0;
  }

  const group = `dispute-restore-${dispute.id}`;
  const paidBack = (await stripe.transfers.list({ transfer_group: group, limit: 1 })).data[0];
  if (paidBack) return paidBack.amount;

  const transfer = await remainingOnTransfer(stripe, transferId);
  const destination =
    typeof transfer.destination === 'string' ? transfer.destination : transfer.destination?.id;
  if (!destination) {
    logger.error('transferReversals: original transfer has no destination; cannot restore', {
      transferId,
      disputeId: dispute.id,
    });
    return 0;
  }

  await stripe.transfers.create(
    {
      amount: reversal.amount,
      currency: reversal.currency,
      destination,
      transfer_group: group,
      metadata: { reason: 'dispute_won', disputeId: dispute.id, reversalId: reversal.id, chargeId },
    },
    { idempotencyKey: group },
  );
  logger.info('transferReversals: returned house share after a won dispute', {
    chargeId,
    disputeId: dispute.id,
    amount: reversal.amount,
  });
  return reversal.amount;
}
