/**
 * A resident payment started while autopay runs (item 6 review, fix 1b, lead
 * 2026-12-15).
 *
 * The holds (residentPaymentHolds.ts) are read once at the start of the run,
 * so a payment the resident starts afterwards is in none of them. Write
 * before read on both sides closes that gap:
 * - createPaymentIntent writes its resident-payment record, then reads the
 *   autopay attempts (rent/startResidentPayment.ts);
 * - the job records its attempt (recordRentAttempt), then, before asking
 *   Stripe to charge, re-reads the guest's records here.
 * Whichever writes second reads the other's write. When both write first,
 * both refuse: nobody pays that run, never both.
 *
 * A record the holds pass decided (`seen`, the same id and writeId) keeps that treatment: held, or
 * canceled before the charge. Any other open record, or a failed read, is not
 * provably dead: the job skips the guest and closes its own attempt as
 * `failed` (`skippedReason`), so it holds nothing; tomorrow's run decides
 * afresh. Read per guest (`guestId ==`, a single-field index), filtered in
 * memory.
 */
import { logger } from 'firebase-functions';
import { residentPaymentCollection } from '../api/firestore';
import type { RentAttemptRef } from './rentAttempts';

export const RESIDENT_PAYMENT_STARTED = 'resident_payment_started';

/** True when the guest has an open resident record the holds pass didn't see. Never throws. */
export async function residentPaymentStartedSince(
  guestId: string,
  seen: ReadonlyMap<string, unknown>,
): Promise<boolean> {
  try {
    const snapshot = await residentPaymentCollection.where('guestId', '==', guestId).get();
    return snapshot.docs.some((doc) => {
      const data = doc.data() ?? {};
      // Freed and re-created under the same key (round 6): a new writeId is a new record.
      return data.open === true && (!seen.has(doc.id) || seen.get(doc.id) !== data.writeId);
    });
  } catch (err) {
    logger.error('residentPaymentHolds: could not re-read resident payments, not charging', {
      guestId,
      err: (err as Error)?.message,
    });
    return true;
  }
}

/** Closes an attempt the job recorded but won't charge. Never throws. */
export async function markRentAttemptSkipped(
  ref: RentAttemptRef,
  context: { guestId: string },
): Promise<void> {
  logger.warn('scheduledRentCollection: resident payment started during the run, not charging', {
    ...context,
    attemptId: ref.id,
  });
  try {
    await ref.update({
      status: 'failed',
      skippedReason: RESIDENT_PAYMENT_STARTED,
      needsReconciliation: false,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    // Left pending, it holds its amount and is asked about at Stripe once
    // stale (staleAttempts.ts: no PaymentIntent, so released and flagged).
    logger.error('rentAttempts: attempt failure write failed', {
      ...context,
      attemptId: ref.id,
      err: (err as Error)?.message,
    });
  }
}
