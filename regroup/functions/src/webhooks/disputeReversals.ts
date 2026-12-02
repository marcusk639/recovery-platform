/**
 * The dispute side of transferReversals.ts (split from it): take the house's
 * share once a dispute holds the money, and give exactly that back when the
 * dispute is won.
 *
 * A charge whose refund failed was paid back to the house (refundPayback.ts)
 * while the failed refund's reversal stays on the transfer, so the transfer
 * alone may no longer hold the dispute's share: the rest is taken from the
 * charge's paybacks, and a won dispute returns everything it took.
 */
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { houseShareOf } from './houseShare';
import {
  NO_OWED,
  offsetsTaken,
  paybackTransfers,
  reversalsOn,
  takeShortfall,
  type OwedLedger,
} from './refundPayback';
import {
  remainingOnTransfer,
  retrieveChargeOrNull,
  transferIdOf,
  type EventContext,
} from './chargeLookup';

/** Dispute statuses in which Stripe has taken the disputed money from the platform. */
const FUNDS_WITHDRAWN: ReadonlySet<Stripe.Dispute.Status> = new Set([
  'needs_response',
  'under_review',
  'lost',
]);

function chargeIdOf(dispute: Stripe.Dispute): string | null {
  return typeof dispute.charge === 'string' ? dispute.charge : (dispute.charge?.id ?? null);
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
  ledger: OwedLedger = NO_OWED,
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

  // Owed first: a payback is marked paid only after its transfer exists.
  const owed = await ledger.forCharge(chargeId);
  const paybacks = await paybackTransfers(stripe, chargeId);
  const mine = (await reversalsOn(stripe, [transferId, ...paybacks.map((p) => p.id)])).filter(
    (r) => r.metadata?.disputeId === dispute.id,
  );
  const tag = { reason: 'dispute' as const, id: dispute.id, chargeId };
  const share = houseShareOf(dispute.amount, charge);
  let taken = mine.reduce((sum, r) => sum + r.amount, 0) + offsetsTaken(owed, tag);
  let created = false;

  // The transfer first, once per dispute (its reversal is the one not taken
  // from a payback).
  if (!mine.some((r) => r.metadata?.fromPayback !== 'true')) {
    const transfer = await remainingOnTransfer(stripe, transferId);
    const amount = Math.min(share - taken, transfer.amount - transfer.amount_reversed);
    if (amount > 0) {
      const reversal = await stripe.transfers.createReversal(
        transferId,
        { amount, metadata: { reason: 'dispute', disputeId: dispute.id, chargeId } },
        { idempotencyKey: `dispute-reversal-${dispute.id}` },
      );
      taken += reversal.amount;
      created = true;
      logger.info('transferReversals: reversed house share of a dispute', {
        chargeId,
        disputeId: dispute.id,
        reversalId: reversal.id,
        amount,
      });
    }
  }
  // Then what the transfer no longer holds, from the charge's paybacks (also
  // what completes a retry after a partial run).
  if (share > taken && (paybacks.length > 0 || owed.some((p) => p.status === 'owed'))) {
    const holding = new Set(
      mine.filter((r) => r.metadata?.fromPayback === 'true').map((r) => r.listedOn),
    );
    const more = await takeShortfall(
      stripe,
      { paybacks, owed, ledger },
      share - taken,
      tag,
      holding,
    );
    created = created || more > 0;
  }
  return created;
}

/**
 * When a dispute is won, Stripe returns the money to the platform; transfer
 * exactly what its reversals took (transfer and paybacks) back to the same house. Returns the
 * cents paid back for this dispute, now or by an earlier delivery (0 when
 * nothing was or could be: no reversal, or no destination).
 */
export async function restoreTransferAfterWonDispute(
  stripe: Stripe,
  dispute: Stripe.Dispute,
  ctx: EventContext,
  ledger: OwedLedger = NO_OWED,
): Promise<number> {
  if (dispute.status !== 'won') return 0;

  const chargeId = chargeIdOf(dispute);
  if (!chargeId) return 0;
  const charge = await retrieveChargeOrNull(stripe, chargeId, ctx);
  if (!charge) return 0;
  const transferId = transferIdOf(charge);
  if (!transferId) return 0;

  const paybacks = await paybackTransfers(stripe, chargeId);
  const taken = (await reversalsOn(stripe, [transferId, ...paybacks.map((p) => p.id)])).filter(
    (r) => r.metadata?.disputeId === dispute.id,
  );
  const owed = await ledger.forCharge(chargeId);
  const reversal = taken.find((r) => r.metadata?.fromPayback !== 'true') ?? taken[0];
  // Offsets: what the dispute took from a payback still owed to the house.
  const amount =
    taken.reduce((sum, r) => sum + r.amount, 0) +
    offsetsTaken(owed, { reason: 'dispute', id: dispute.id, chargeId });
  if (amount <= 0) {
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
      amount,
      currency: reversal?.currency ?? 'usd',
      destination,
      transfer_group: group,
      metadata: {
        reason: 'dispute_won',
        disputeId: dispute.id,
        ...(reversal ? { reversalId: reversal.id } : {}),
        chargeId,
      },
    },
    { idempotencyKey: group },
  );
  logger.info('transferReversals: returned house share after a won dispute', {
    chargeId,
    disputeId: dispute.id,
    amount,
  });
  return amount;
}
