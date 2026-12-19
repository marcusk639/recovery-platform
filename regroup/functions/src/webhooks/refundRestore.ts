import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { refundEventSuperseded } from './refundFailureRent';

/**
 * Puts a refunded rent payment back on the resident's balance (#198; owner
 * decision 2026-11-09). Only for a payment that lowered rentOwed when it
 * succeeded (rentApplied), and never more than it took off. Stripe's
 * amount_refunded is cumulative, so refundRestoredCents on the payment doc
 * records how much has been put back, and a repeated or later event restores
 * only the difference. The read and both writes are one transaction.
 *
 * A payload older than the last failed-refund reconcile is skipped (it may
 * still count a refund that failed), and an applied one records its event
 * time so a reconcile that read Stripe before it reads again
 * (refundFailureRent.ts).
 *
 * Returns the cents put back (0 when there was nothing to do).
 */
export async function restoreRefundedRent(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  amountRefundedCents: number,
  eventCreated?: number,
): Promise<number> {
  const paymentRef = db.collection('payments').doc(paymentIntentId);
  const restored = await db.runTransaction(async (txn) => {
    const payment = await txn.get(paymentRef);
    if (!payment.exists || payment.get('rentApplied') !== true) return 0;
    if (refundEventSuperseded(payment, eventCreated)) return 0;
    const guestId = payment.get('guestId');
    if (typeof guestId !== 'string' || !guestId) return 0;
    const guestRef = db.collection('guests').doc(guestId);
    // A removed resident has no balance to restore. Throwing here would fail
    // the event on every retry (review finding).
    if (!(await txn.get(guestRef)).exists) return 0;

    const applied = Number(payment.get('rentAppliedAmountCents') ?? payment.get('amount') ?? 0);
    // Shared cap with lost disputes (disputeRentRestore.ts): together they
    // never put back more than the payment took off.
    const byDisputes = Number(payment.get('disputeRestoredCents') ?? 0);
    const target = Math.min(amountRefundedCents, Math.max(0, applied - byDisputes));
    const already = Number(payment.get('refundRestoredCents') ?? 0);
    const delta = target - already;
    if (!(delta > 0)) return 0;

    txn.update(guestRef, {
      rentOwed: admin.firestore.FieldValue.increment(delta),
    });
    const stamp =
      eventCreated === undefined
        ? {}
        : {
            refundRestoreEventMs: Math.max(
              Number(payment.get('refundRestoreEventMs')) || 0,
              (eventCreated + 1) * 1000,
            ),
          };
    txn.set(paymentRef, { refundRestoredCents: target, ...stamp }, { merge: true });
    return delta;
  });

  if (restored > 0) {
    logger.info('charge.refunded: put the refund back on the balance', {
      paymentIntentId,
      restoredCents: restored,
    });
  }
  return restored;
}

/**
 * How much a succeeded rent payment takes off the balance. A refund handled
 * before the payment (Stripe doesn't promise order, and a failed delivery
 * retries later) is netted out here, and recorded as already restored, so
 * the refund isn't lost and a later refund event adds back only the rest.
 */
export function rentDecrementCents(
  amountCents: number,
  refundedAmountCents: unknown,
): { decrement: number; alreadyRestored: number } {
  const refunded = Number(refundedAmountCents);
  const alreadyRestored = Number.isFinite(refunded)
    ? Math.min(Math.max(0, refunded), amountCents)
    : 0;
  return { decrement: amountCents - alreadyRestored, alreadyRestored };
}

/**
 * The payment-record fields payment_intent.succeeded writes with the rent
 * decrement, in its transaction (XL-3). The restore bookkeeping that refunds,
 * disputes and failed refunds trust (refundRestoredCents, disputeRestoredCents,
 * disputeRestores, refundRestoreEventMs, refundRestoreAsOfMs) is written or
 * cleared here, never left as found: the record may have been created by a
 * client with any of them pre-set (a pre-set refundRestoredCents would stop a
 * later refund from putting the rent back). Before rentApplied none of them
 * can hold a server value, since every restore needs rentApplied (a failed
 * refund recorded first only copies refundRestoredCents as it found it),
 * except refundRestoreAsOfMs: a failed refund reconciled first records when
 * it read Stripe, which is never in the future, so only a future value is
 * dropped. refundedAmountCents is kept (charge.refunded may land first,
 * #198), and is netted out by rentDecrementCents. refundFailures is kept too:
 * a failed refund recorded first is real. A client-set entry can't touch the
 * rent arithmetic (recordFailedRefund reads only its own refund's key), but
 * it does make refundChecks refuse app refunds of the payment; the rules'
 * payments create allowlist is what keeps clients from setting it.
 * rentApplied itself is trusted as found, so these resets rely on that
 * allowlist too for a record a client created with rentApplied already set.
 */
export function rentAppliedFields(
  amountCents: number,
  alreadyRestored: number,
  refundRestoreAsOfMs: unknown,
  nowMs: number,
): Record<string, unknown> {
  const remove = admin.firestore.FieldValue.delete();
  const asOf = Number(refundRestoreAsOfMs);
  const asOfValid = Number.isFinite(asOf) && asOf <= nowMs;
  return {
    rentApplied: true,
    rentAppliedAmountCents: amountCents,
    refundRestoredCents: alreadyRestored,
    disputeRestoredCents: 0,
    disputeRestores: remove,
    disputeRestoreUndone: remove,
    refundRestoreEventMs: remove,
    ...(asOfValid ? {} : { refundRestoreAsOfMs: remove }),
  };
}
