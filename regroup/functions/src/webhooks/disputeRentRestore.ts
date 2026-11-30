import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';

/**
 * Puts the rent back on the resident's balance when a dispute takes the
 * payment for good: a card dispute lost, or an ACH reversal, which is final
 * (owner decision 2026-11-29). The resident got the money back, so the house
 * is owed it again.
 *
 * Only for a payment that lowered rentOwed (rentApplied). The cap is shared
 * with refunds (refundRestore.ts): refundRestoredCents plus disputeRestoredCents
 * never exceeds what the payment took off the balance. Each dispute is applied
 * once: `disputeRestores.{disputeId}` records what it put back, even 0 when
 * the cap left nothing. The reads and writes are one transaction.
 *
 * Returns the cents put back (0 when there was nothing to do).
 */
export async function restoreDisputedRent(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  disputeId: string,
  disputedCents: number,
): Promise<number> {
  // Stripe ids are [A-Za-z0-9_]; anything else would write a wrong field path.
  if (!/^[A-Za-z0-9_]+$/.test(disputeId)) {
    logger.warn('restoreDisputedRent: unexpected dispute id, skipped', { paymentIntentId });
    return 0;
  }
  const paymentRef = db.collection('payments').doc(paymentIntentId);
  const restored = await db.runTransaction(async (txn) => {
    const payment = await txn.get(paymentRef);
    if (!payment.exists || payment.get('rentApplied') !== true) return 0;
    if (payment.get(`disputeRestores.${disputeId}`) !== undefined) return 0;
    const guestId = payment.get('guestId');
    if (typeof guestId !== 'string' || !guestId) return 0;
    const guestRef = db.collection('guests').doc(guestId);
    // A removed resident has no balance to restore; throwing would fail the
    // event on every retry.
    if (!(await txn.get(guestRef)).exists) return 0;

    const applied = Number(payment.get('rentAppliedAmountCents') ?? payment.get('amount') ?? 0);
    const byRefunds = Number(payment.get('refundRestoredCents') ?? 0);
    const byDisputes = Number(payment.get('disputeRestoredCents') ?? 0);
    const delta = Math.max(0, Math.min(disputedCents, applied - byRefunds - byDisputes));

    if (delta > 0) {
      txn.update(guestRef, { rentOwed: admin.firestore.FieldValue.increment(delta) });
    }
    txn.update(paymentRef, {
      disputeRestoredCents: byDisputes + delta,
      [`disputeRestores.${disputeId}`]: delta,
    });
    return delta;
  });

  if (restored > 0) {
    logger.info('dispute: put the disputed rent back on the balance', {
      paymentIntentId,
      disputeId,
      restoredCents: restored,
    });
  }
  return restored;
}
