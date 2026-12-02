/**
 * Gives a house back what a refund took from it when that refund fails.
 *
 * Confirmed in Stripe test mode (2026-12-01, a destination charge refunded
 * with the async-failure card pm_card_refundFail): when a refund fails, Stripe
 * returns the refunded amount to the PLATFORM balance (a `refund_failure`
 * balance transaction), lowers `charge.amount_refunded` again, and leaves
 * every transfer reversal in place: the one our webhook made (metadata
 * `refundId`) and the one Stripe made itself for a Dashboard refund with
 * `reverse_transfer`. Nothing is re-transferred to the house. Without this the
 * platform keeps both the returned refund and the house's share. Docs:
 * https://docs.stripe.com/refunds#failed-refunds ("If your platform uses
 * Connect with destination charges, funds from a failed refund deposit to your
 * platform account's Stripe balance").
 *
 * A reversal can't be undone, so the house is paid back with a new transfer of
 * exactly what was reversed for that refund, to the original transfer's
 * account, in the transfer group `refund-payback-{chargeId}` with the refund id
 * in its metadata. Once per refund: an existing payback is found by its
 * metadata (Stripe's idempotency keys expire after 24 hours), and the
 * idempotency key covers concurrent deliveries.
 *
 * A payback is money the house can be asked for again: if the resident is
 * then refunded again on the same charge, the original transfer may no longer
 * hold that refund's share (the failed refund's reversal is still on it), so
 * the shortfall is reversed from the charge's paybacks (reverseFromPaybacks).
 */
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';

/** Stripe refund statuses in which no money reached the resident. */
export const refundDidFail = (status: string | null | undefined): boolean =>
  status === 'failed' || status === 'canceled';

export const paybackGroup = (chargeId: string): string => `refund-payback-${chargeId}`;

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

/** The transfers that paid the house back for this charge's failed refunds. */
export async function paybackTransfers(
  stripe: Stripe,
  chargeId: string,
): Promise<Stripe.Transfer[]> {
  return (await stripe.transfers.list({ transfer_group: paybackGroup(chargeId), limit: 100 })).data;
}

/** A reversal and the transfer it was listed under. */
export type ListedReversal = Stripe.TransferReversal & { listedOn: string };

/** Every reversal on these transfers (the charge's own, then its paybacks). */
export async function reversalsOn(
  stripe: Stripe,
  transferIds: readonly string[],
): Promise<ListedReversal[]> {
  const all: ListedReversal[] = [];
  for (const id of transferIds) {
    const page = await stripe.transfers.listReversals(id, { limit: 100 });
    all.push(...page.data.map((r) => ({ ...r, listedOn: id })));
  }
  return all;
}

/** What a reversal step is for: a refund or a dispute, and its id. */
export interface ReversalTag {
  reason: 'refund' | 'dispute';
  id: string;
  chargeId: string;
  /** A refund's whole share, recorded when it takes more than one reversal. */
  wantedCents?: number;
}

/** The metadata every reversal for this refund or dispute carries. */
export const tagMetadata = (tag: ReversalTag): Record<string, string> => ({
  ...(tag.reason === 'refund'
    ? { reason: 'refund', refundId: tag.id }
    : { reason: 'dispute', disputeId: tag.id }),
  chargeId: tag.chargeId,
  ...(tag.wantedCents !== undefined ? { wantedCents: String(tag.wantedCents) } : {}),
});

/** What was reversed from the house for this refund, by our webhook or by Stripe. */
export function reversedForRefund(
  refund: Pick<Stripe.Refund, 'id' | 'transfer_reversal'>,
  reversals: readonly Stripe.TransferReversal[],
): number {
  const stripeMade = idOf(refund.transfer_reversal);
  return reversals
    .filter(
      (r) => r.metadata?.refundId === refund.id || (stripeMade !== null && r.id === stripeMade),
    )
    .reduce((sum, r) => sum + r.amount, 0);
}

/**
 * Pays the house back what this failed refund took from it. Returns the cents
 * paid back for it, now or by an earlier delivery (0 when nothing had been
 * taken, e.g. a pending refund that failed, or the charge has no transfer).
 */
export async function returnFailedRefundShare(
  stripe: Stripe,
  charge: Stripe.Charge,
  refund: Stripe.Refund,
): Promise<number> {
  const transferId = idOf(charge.transfer);
  if (!transferId || !refundDidFail(refund.status)) return 0;

  const paybacks = await paybackTransfers(stripe, charge.id);
  const done = paybacks.find((t) => t.metadata?.refundId === refund.id);
  if (done) return done.amount;

  const reversals = await reversalsOn(stripe, [transferId, ...paybacks.map((p) => p.id)]);
  const amount = reversedForRefund(refund, reversals);
  if (amount <= 0) return 0;

  const original = await stripe.transfers.retrieve(transferId);
  const destination = idOf(original.destination);
  if (!destination) {
    // Never expected; fail the event so Stripe retries rather than record a
    // payback of 0 for good.
    logger.error('refundPayback: original transfer has no destination; cannot pay back', {
      chargeId: charge.id,
      refundId: refund.id,
      transferId,
      amount,
    });
    throw new Error(`refundPayback: transfer ${transferId} has no destination`);
  }
  await stripe.transfers.create(
    {
      amount,
      currency: original.currency,
      destination,
      transfer_group: paybackGroup(charge.id),
      metadata: { reason: 'refund_failed', refundId: refund.id, chargeId: charge.id },
    },
    { idempotencyKey: `refund-payback-${refund.id}` },
  );
  logger.info('refundPayback: paid the house back for a failed refund', {
    chargeId: charge.id,
    refundId: refund.id,
    amount,
  });
  return amount;
}

/**
 * Reverses up to `amount` of a refund's or dispute's share from the charge's
 * paybacks, for when the original transfer no longer holds it. Returns the
 * cents reversed. One reversal per payback, keyed by reason, id and payback
 * and carrying the id like every reversal, so running totals and the
 * once-only checks count it. Paybacks in `skip` already hold a reversal for
 * this id (a retry after a partial run) and are left alone.
 */
export async function reverseFromPaybacks(
  stripe: Stripe,
  paybacks: readonly Stripe.Transfer[],
  amount: number,
  tag: ReversalTag,
  skip: ReadonlySet<string> = new Set(),
): Promise<number> {
  let reversed = 0;
  for (const payback of paybacks) {
    const left = amount - reversed;
    if (left <= 0) break;
    if (skip.has(payback.id)) continue;
    const fresh = await stripe.transfers.retrieve(payback.id);
    const take = Math.min(left, fresh.amount - fresh.amount_reversed);
    if (take <= 0) continue;
    const reversal = await stripe.transfers.createReversal(
      payback.id,
      { amount: take, metadata: { ...tagMetadata(tag), fromPayback: 'true' } },
      { idempotencyKey: `${tag.reason}-reversal-${tag.id}-${payback.id}` },
    );
    reversed += reversal.amount;
    logger.info('refundPayback: reversed a share from a payback', {
      reason: tag.reason,
      id: tag.id,
      chargeId: tag.chargeId,
      paybackId: payback.id,
      amount: reversal.amount,
    });
  }
  return reversed;
}
