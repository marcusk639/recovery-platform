/**
 * Paying a house back for a refund that failed (owner decision 2026-12-02,
 * "Split them"): the payback is first recorded as owed (refundPaybackOwed.ts),
 * then the transfer is tried. A Stripe refusal or an unanswered call (the
 * platform's available balance is short, a timeout, a 5xx) leaves it owed
 * and the caller carries on; scheduled/refundPaybackRetry.ts tries again.
 *
 * The transfer goes to the original transfer's account, in the group
 * `refund-payback-{chargeId}` with the refund id in its metadata, under the
 * record's idempotency key (attemptPayback). Before each try an existing
 * transfer is looked for by that metadata, so a payback is never made twice,
 * even after Stripe forgets a key (24 hours). Stripe caches a refused request
 * under its key ("Retrying a cached 400 response with the same key returns
 * the same error", docs.stripe.com/error-low-level), so a definite refusal
 * moves the next try to a new key.
 */
import type * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isStripeRefusal } from '../util/stripe';
import {
  paybackGroup,
  paybackTransfers,
  refundDidFail,
  reversalsOn,
  reversedForRefund,
  type OwedLedger,
} from './refundPayback';
import {
  dueCents,
  offsetFor,
  owedPaybacksForCharge,
  readPayback,
  recordOwedPayback,
  type OwedPayback,
} from './refundPaybackOwed';
import { claimPaybackSend, markPaybackAttempt, markPaybackPaid } from './refundPaybackSend';

export interface PaybackState {
  /** What the house is paid back, or owed, for the refund (0 when nothing was taken). */
  cents: number;
  paid: boolean;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

/**
 * Nothing was made: a 400/402/404 refusal (isStripeRefusal), or a key reused
 * with other parameters (StripeIdempotencyError; not idempotency_key_in_use,
 * a same-key request still running).
 */
const isDefiniteRefusal = (err: unknown): boolean => {
  const e = err as { type?: unknown; code?: unknown };
  return (
    isStripeRefusal(err) ||
    (e?.type === 'StripeIdempotencyError' && e.code !== 'idempotency_key_in_use')
  );
};

/** An error Stripe answered or a call it didn't (the SDK's error types all start "Stripe"). */
const isStripeError = (err: unknown): boolean =>
  typeof (err as { type?: unknown })?.type === 'string' &&
  String((err as { type: string }).type).startsWith('Stripe');

/** How long a payback recorded at 0 (nothing reversed yet) is checked for a late reversal. */
export const ZERO_RECHECK_MS = 24 * 60 * 60 * 1000;

/**
 * Tries the payback's transfer once; a Stripe failure leaves it owed. The
 * amount is what is reversed for the refund now (a reversal can land after
 * the failure), never less than recorded, less offsets; sending is claimed
 * in a transaction first (claimPaybackSend), so no offset is taken from money
 * in flight. The key is the record's fixed one while the amount is the one
 * recorded; offsets that lower it change the key (Stripe refuses a key reused
 * with other parameters), and the metadata lookup still prevents a second
 * transfer.
 */
export async function attemptPayback(
  stripe: Stripe,
  db: admin.firestore.Firestore,
  record: OwedPayback,
  nowMs: number = Date.now(),
): Promise<PaybackState> {
  if (record.status === 'paid') return { cents: dueCents(record), paid: true };
  const paybacks = await paybackTransfers(stripe, record.chargeId);
  const made = paybacks.find((t) => t.metadata?.refundId === record.refundId);
  if (made) {
    await markPaybackPaid(db, record.refundId, made.id);
    // Made under an answer that was lost, while an offset was taken from it.
    const now = await readPayback(db, record.refundId);
    if (now && made.amount > dueCents(now)) {
      logger.error('refundPayback: paid back more than was still due', {
        refundId: record.refundId,
        chargeId: record.chargeId,
        paid: made.amount,
        due: dueCents(now),
      });
    }
    return { cents: made.amount, paid: true };
  }
  const reversals = record.transferId
    ? await reversalsOn(stripe, [record.transferId, ...paybacks.map((p) => p.id)])
    : [];
  const owed = await owedPaybacksForCharge(db, record.chargeId);
  const reversedNow =
    reversedForRefund(
      { id: record.refundId, transfer_reversal: record.stripeReversalId },
      reversals,
    ) + offsetFor(owed, { reason: 'refund', id: record.refundId });

  const claim = await claimPaybackSend(db, record.refundId, reversedNow, nowMs);
  if (claim.kind === 'paid') return { cents: dueCents(record), paid: true };
  if (claim.kind === 'busy') return { cents: dueCents(record), paid: false };
  if (claim.kind === 'nothingDue') {
    const r = claim.record;
    if (!r) return { cents: 0, paid: false };
    // Nothing reversed yet (a pending refund that failed): look again for a
    // day for a late reversal, then close it.
    if (r.amountCents === 0 && nowMs - r.owedSinceMs < ZERO_RECHECK_MS) {
      return { cents: 0, paid: false };
    }
    await markPaybackPaid(db, record.refundId, null);
    return { cents: 0, paid: true };
  }

  const { cents, record: claimed, atMs: claimAtMs } = claim;
  // The fixed key for the first try at the recorded amount; after a definite
  // refusal or a lower amount, one with both in it (Stripe caches a refused
  // request under its key, and refuses a key reused with other parameters).
  // An ambiguous answer leaves the counter, so its retry repeats the same key.
  // A first ambiguous answer is retried under the same key (it may still
  // answer); past it, Stripe would only replay its cached answer.
  const ambiguousStep = Math.max(0, claimed.ambiguous - 1);
  const key =
    cents === claimed.amountCents && claimed.refusals === 0 && ambiguousStep === 0
      ? claimed.idempotencyKey
      : `${claimed.idempotencyKey}-${cents}-${claimed.refusals}` +
        (ambiguousStep > 0 ? `-${ambiguousStep}` : '');
  const ids = { refundId: record.refundId, chargeId: record.chargeId };
  try {
    const transfer = await stripe.transfers.create(
      {
        amount: cents,
        currency: claimed.currency,
        destination: claimed.destination,
        transfer_group: paybackGroup(record.chargeId),
        metadata: { reason: 'refund_failed', ...ids },
      },
      { idempotencyKey: key },
    );
    await markPaybackPaid(db, record.refundId, transfer.id);
    logger.info('refundPayback: paid the house back for a failed refund', {
      ...ids,
      amount: cents,
    });
    return { cents, paid: true };
  } catch (err) {
    if (!isStripeError(err)) throw err;
    const code = (err as { code?: unknown }).code;
    const errorCode = typeof code === 'string' ? code : String((err as { type: string }).type);
    logger.warn('refundPayback: payback owed; the transfer was not made', {
      ...ids,
      amount: cents,
      errorCode,
    });
    // A key reused with other parameters moves the key on, but an earlier
    // request under it may have run: the claim stays until a lookup settles it.
    const keyReused = (err as { type?: unknown }).type === 'StripeIdempotencyError';
    await markPaybackAttempt(
      db,
      record.refundId,
      errorCode,
      isDefiniteRefusal(err),
      claimAtMs,
      keyReused,
    );
    return { cents, paid: false };
  }
}

/**
 * Records what a failed refund took from the house as owed (once), then
 * tries to pay it. Nothing is owed when nothing was reversed for it (a
 * pending refund that failed), but a record at 0 is kept for a day in case
 * a reversal lands late. Throws only on a missing destination or a non-Stripe
 * failure; the money itself never fails the event.
 */
export async function oweFailedRefundShare(
  stripe: Stripe,
  db: admin.firestore.Firestore,
  ledger: OwedLedger,
  charge: Stripe.Charge,
  refund: Stripe.Refund,
): Promise<PaybackState> {
  const transferId = idOf(charge.transfer);
  if (!transferId || !refundDidFail(refund.status)) return { cents: 0, paid: true };

  let record = await readPayback(db, refund.id);
  if (!record) {
    const paybacks = await paybackTransfers(stripe, charge.id);
    const reversals = await reversalsOn(stripe, [transferId, ...paybacks.map((p) => p.id)]);
    const owed = await ledger.forCharge(charge.id);
    const amount =
      reversedForRefund(refund, reversals) + offsetFor(owed, { reason: 'refund', id: refund.id });
    const original = await stripe.transfers.retrieve(transferId);
    const destination = idOf(original.destination);
    if (!destination) {
      logger.error('refundPayback: original transfer has no destination; cannot pay back', {
        chargeId: charge.id,
        refundId: refund.id,
        transferId,
        amount,
      });
      throw new Error(`refundPayback: transfer ${transferId} has no destination`);
    }
    record = await recordOwedPayback(db, {
      refundId: refund.id,
      chargeId: charge.id,
      amountCents: amount,
      destination,
      currency: original.currency,
      idempotencyKey: `refund-payback-${refund.id}`,
      transferId,
      stripeReversalId: idOf(refund.transfer_reversal),
      houseId: charge.metadata?.houseId || null,
      paymentIntentId: idOf(charge.payment_intent),
    });
  }
  return attemptPayback(stripe, db, record);
}
