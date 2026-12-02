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
 * exactly what was reversed for that refund (refundPaybackPay.ts: recorded as
 * owed first, then tried; refundPaybackOwed.ts holds the record).
 *
 * This module holds the Stripe side every path shares: the paybacks of a
 * charge, the reversals on its transfer and paybacks, and taking a share the
 * transfer no longer holds (a refund made again, or a dispute, after a failed
 * refund's reversal stayed on it): first from paybacks already paid, by
 * reversal (reverseFromPaybacks), then from paybacks still owed, by offset
 * (takeShortfall).
 */
import type Stripe from 'stripe';
import type * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import {
  offsetFor,
  offsetKey,
  owedPaybacksForCharge,
  settleFromOwed,
  type OwedPayback,
} from './refundPaybackOwed';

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
  // transfers.list, never the Search API: a list is strongly consistent, so a
  // transfer that was just made is found (search lags about a minute, and a
  // miss there would let a retry under a new key pay the house twice). The
  // transfer group needs no time window, so clock skew can't hide one.
  const all: Stripe.Transfer[] = [];
  let startingAfter: string | undefined;
  for (;;) {
    const page = await stripe.transfers.list({
      transfer_group: paybackGroup(chargeId),
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    all.push(...page.data);
    if (!page.has_more || page.data.length === 0) return all;
    startingAfter = page.data[page.data.length - 1].id;
  }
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

/**
 * The charge's paybacks still owed (refundPaybackOwed.ts), and taking a share
 * from one instead of a reversal. Firestore-backed in production; a caller
 * without one (some tests) sees none.
 */
export interface OwedLedger {
  forCharge(chargeId: string): Promise<OwedPayback[]>;
  settle(refundId: string, tag: ReversalTag, cents: number): Promise<number>;
}

export const owedLedgerIn = (db: admin.firestore.Firestore): OwedLedger => ({
  forCharge: (chargeId) => owedPaybacksForCharge(db, chargeId),
  settle: (refundId, tag, cents) => settleFromOwed(db, refundId, tag, cents),
});

export const NO_OWED: OwedLedger = {
  forCharge: async () => [],
  settle: async () => 0,
};

/** What offsets on owed paybacks took for this tag (0 with none). */
export const offsetsTaken = (owed: readonly OwedPayback[], tag: ReversalTag): number =>
  offsetFor(owed, tag);

/**
 * Takes up to `amount` of a share the transfer no longer holds: first by
 * reversals from paybacks already paid, then from paybacks still owed (an
 * offset, since that money hasn't reached the house). Returns the cents taken.
 */
export async function takeShortfall(
  stripe: Stripe,
  sources: {
    paybacks: readonly Stripe.Transfer[];
    owed: readonly OwedPayback[];
    ledger: OwedLedger;
  },
  amount: number,
  tag: ReversalTag,
  skip?: ReadonlySet<string>,
): Promise<number> {
  let taken =
    sources.paybacks.length > 0
      ? await reverseFromPaybacks(stripe, sources.paybacks, amount, tag, skip)
      : 0;
  for (const p of sources.owed) {
    if (taken >= amount) break;
    if (p.status !== 'owed' || p.refundId === tag.id) continue;
    // Already counted by the caller (its offsets are in the totals), or paid
    // already (its transfer exists; reverseFromPaybacks took from it above).
    if (p.offsets[offsetKey(tag)] !== undefined) continue;
    if (sources.paybacks.some((t) => t.metadata?.refundId === p.refundId)) continue;
    taken += await sources.ledger.settle(p.refundId, tag, amount - taken);
  }
  return taken;
}
