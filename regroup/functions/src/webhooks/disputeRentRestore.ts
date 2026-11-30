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

/**
 * Undoes a dispute's rent restore when the dispute is won after it: the
 * payment stands, so the rent comes off the resident's balance again
 * (otherwise the house would be paid twice, once by the returned share and
 * once by the resident). Takes back exactly what `disputeRestores.{id}` put
 * back, once, and records it in `disputeRestoreUndone.{id}`; the restore entry
 * stays (at 0) so no later event restores it again. One transaction.
 *
 * Defensive, not expected to run: Stripe documents ACH disputes as final
 * (https://docs.stripe.com/payments/ach-direct-debit, "Disputes"), and its
 * proof-of-authorization case is an inquiry, which never restores rent
 * (same page, "Proof of authorization").
 *
 * Returns the cents taken back off the balance (0 when there was nothing to do).
 */
export async function undoDisputedRent(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  disputeId: string,
): Promise<number> {
  if (!/^[A-Za-z0-9_]+$/.test(disputeId)) return 0;
  const paymentRef = db.collection('payments').doc(paymentIntentId);
  const undone = await db.runTransaction(async (txn) => {
    const payment = await txn.get(paymentRef);
    if (!payment.exists) return 0;
    const restored = Number(payment.get(`disputeRestores.${disputeId}`) ?? 0);
    if (!(restored > 0)) return 0;
    const guestId = payment.get('guestId');
    const guestRef =
      typeof guestId === 'string' && guestId ? db.collection('guests').doc(guestId) : null;
    const guestExists = guestRef ? (await txn.get(guestRef)).exists : false;

    if (guestRef && guestExists) {
      txn.update(guestRef, { rentOwed: admin.firestore.FieldValue.increment(-restored) });
    }
    txn.update(paymentRef, {
      disputeRestoredCents: Math.max(
        0,
        Number(payment.get('disputeRestoredCents') ?? 0) - restored,
      ),
      [`disputeRestores.${disputeId}`]: 0,
      [`disputeRestoreUndone.${disputeId}`]: restored,
    });
    return restored;
  });
  if (undone > 0) {
    logger.info('dispute: won after its rent was put back; taken off the balance again', {
      paymentIntentId,
      disputeId,
      undoneCents: undone,
    });
  }
  return undone;
}

/** What this dispute has put back on the resident's balance so far (0 for none). */
export async function rentRestoredFor(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  disputeId: string,
): Promise<number> {
  if (!/^[A-Za-z0-9_]+$/.test(disputeId)) return 0;
  const snap = await db.collection('payments').doc(paymentIntentId).get();
  if (!snap.exists) return 0;
  const cents = Number(snap.get(`disputeRestores.${disputeId}`) ?? 0);
  return cents > 0 ? cents : 0;
}
