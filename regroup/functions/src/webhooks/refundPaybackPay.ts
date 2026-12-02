/**
 * Paying a house back for a refund that failed (owner decision 2026-12-02,
 * "Split them"): the payback is first recorded as owed (refundPaybackOwed.ts),
 * then the transfer is tried. A Stripe refusal or an unanswered call (the
 * platform's available balance is short, a timeout, a 5xx) leaves it owed
 * and the caller carries on; scheduled/refundPaybackRetry.ts tries again.
 *
 * The transfer goes to the original transfer's account, in the group
 * `refund-payback-{chargeId}` with the refund id in its metadata, under the
 * record's fixed idempotency key `refund-payback-{refundId}`. Before each try
 * an existing transfer is looked for by that metadata, so a payback is never
 * made twice, even after Stripe forgets the key (24 hours). Stripe caches a
 * refused attempt under its key ("Retrying a cached 400 response with the
 * same key returns the same error", docs.stripe.com/error-low-level), so a
 * payback refused for funds is retried in earnest once the key expires.
 */
import type * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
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
  markPaybackAttempt,
  markPaybackPaid,
  offsetFor,
  readPayback,
  recordOwedPayback,
  type OwedPayback,
} from './refundPaybackOwed';

export interface PaybackState {
  /** What the house is paid back, or owed, for the refund (0 when nothing was taken). */
  cents: number;
  paid: boolean;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

/** An error Stripe answered or a call it didn't (the SDK's error types all start "Stripe"). */
const isStripeError = (err: unknown): boolean =>
  typeof (err as { type?: unknown })?.type === 'string' &&
  String((err as { type: string }).type).startsWith('Stripe');

/** Tries the payback's transfer once; a Stripe failure leaves it owed. */
export async function attemptPayback(
  stripe: Stripe,
  db: admin.firestore.Firestore,
  record: OwedPayback,
): Promise<PaybackState> {
  const cents = dueCents(record);
  if (record.status === 'paid') return { cents, paid: true };
  const made = (await paybackTransfers(stripe, record.chargeId)).find(
    (t) => t.metadata?.refundId === record.refundId,
  );
  if (made) {
    await markPaybackPaid(db, record.refundId, made.id);
    return { cents: made.amount, paid: true };
  }
  if (cents <= 0) {
    // Later refunds or disputes took all of it instead of a reversal.
    await markPaybackPaid(db, record.refundId, null);
    return { cents: 0, paid: true };
  }
  const ids = { refundId: record.refundId, chargeId: record.chargeId };
  try {
    const transfer = await stripe.transfers.create(
      {
        amount: cents,
        currency: record.currency,
        destination: record.destination,
        transfer_group: paybackGroup(record.chargeId),
        metadata: { reason: 'refund_failed', ...ids },
      },
      { idempotencyKey: record.idempotencyKey },
    );
    await markPaybackPaid(db, record.refundId, transfer.id);
    logger.info('refundPayback: paid the house back for a failed refund', {
      ...ids,
      amount: cents,
    });
    // A share a later refund or dispute took while this was in flight was
    // paid anyway: ids and amounts only, for a manual look.
    const after = await readPayback(db, record.refundId);
    if (after && dueCents(after) < cents) {
      logger.error('refundPayback: paid back more than was still due', {
        ...ids,
        paid: cents,
        due: dueCents(after),
      });
    }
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
    await markPaybackAttempt(db, record.refundId, errorCode);
    return { cents, paid: false };
  }
}

/**
 * Records what a failed refund took from the house as owed (once), then
 * tries to pay it. Nothing is owed when nothing was reversed for it (a
 * pending refund that failed). Throws only on a missing destination or a
 * non-Stripe failure; the money itself never fails the event.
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
    if (amount <= 0) return { cents: 0, paid: true };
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
      houseId: charge.metadata?.houseId || null,
      paymentIntentId: idOf(charge.payment_intent),
    });
  }
  return attemptPayback(stripe, db, record);
}
