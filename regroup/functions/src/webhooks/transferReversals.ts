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
import { houseNetShare, platformMarginOf, refundShareThrough } from './houseShare';
import {
  NO_OWED,
  paybackTransfers,
  refundDidFail,
  reversalsOn,
  tagMetadata,
  takeShortfall,
  type OwedLedger,
} from './refundPayback';
import {
  remainingOnTransfer,
  retrieveChargeOrNull,
  transferIdOf,
  type EventContext,
} from './chargeLookup';

export { retrieveChargeOrNull, type EventContext } from './chargeLookup';
export { reverseTransferForDispute, restoreTransferAfterWonDispute } from './disputeReversals';

/**
 * Reverse the house's net share of every settled refund on a charge that
 * hasn't already been reversed. Returns how many reversals were created.
 */
export async function reverseTransfersForRefunds(
  stripe: Stripe,
  chargeId: string,
  ctx: EventContext,
  ledger: OwedLedger = NO_OWED,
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
  // Paybacks still owed count too: a share taken from one is an offset.
  const anyFailed = listed.some((r) => refundDidFail(r.status));
  // Owed first: a payback is marked paid only after its transfer exists, so
  // one paid in between is in the transfer list read after.
  const owed = anyFailed ? await ledger.forCharge(chargeId) : [];
  const paybacks = anyFailed ? await paybackTransfers(stripe, chargeId) : [];
  const sources = { paybacks, owed, ledger };
  const canTopUp = paybacks.length > 0 || owed.some((p) => p.status === 'owed');
  const reversedByRefund = new Map<string, number>();
  // A share taken in several parts records its whole (wantedCents, on a
  // reversal or an offset), and which paybacks hold a part, so a retry after
  // a partial run completes it.
  const wantedByRefund = new Map<string, number>();
  const paybacksHolding = new Map<string, Set<string>>();
  for (const p of owed) {
    for (const [key, cents] of Object.entries(p.offsets)) {
      if (!key.startsWith('refund:')) continue;
      const id = key.slice('refund:'.length);
      reversedByRefund.set(id, (reversedByRefund.get(id) ?? 0) + Number(cents || 0));
      const wanted = Number(p.wanted[key]);
      if (Number.isFinite(wanted))
        wantedByRefund.set(id, Math.max(wanted, wantedByRefund.get(id) ?? 0));
    }
  }
  for (const r of await reversalsOn(stripe, [transferId, ...paybacks.map((p) => p.id)])) {
    const id = r.metadata?.refundId;
    if (!id) continue;
    reversedByRefund.set(id, (reversedByRefund.get(id) ?? 0) + r.amount);
    const wanted = Number(r.metadata?.wantedCents);
    if (Number.isFinite(wanted))
      wantedByRefund.set(id, Math.max(wanted, wantedByRefund.get(id) ?? 0));
    if (r.listedOn !== transferId) {
      paybacksHolding.set(id, (paybacksHolding.get(id) ?? new Set()).add(r.listedOn));
    }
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
    let done = reversedByRefund.get(r.id) ?? 0;
    const wanted = wantedByRefund.get(r.id) ?? 0;
    if (wanted > done && canTopUp) {
      done += await takeShortfall(
        stripe,
        sources,
        wanted - done,
        { reason: 'refund', id: r.id, chargeId, wantedCents: wanted },
        paybacksHolding.get(r.id),
      );
    }
    reversedSoFar += done;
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
    // A failed refund's reversal stays on the transfer, and its payback holds
    // that money now: a refund made again takes the rest from there.
    const split = wanted > amount && canTopUp;
    const tag = { reason: 'refund' as const, id: refund.id, chargeId };
    const splitTag = split ? { ...tag, wantedCents: wanted } : tag;
    let reversed = 0;
    if (amount > 0) {
      const reversal = await stripe.transfers.createReversal(
        transferId,
        { amount, metadata: tagMetadata(splitTag) },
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
    if (split) reversed += await takeShortfall(stripe, sources, wanted - reversed, splitTag);
    if (reversed <= 0) continue;
    reversedSoFar += reversed;
    created += 1;
  }
  return created;
}
