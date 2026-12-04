/**
 * The Firestore side of a rent refund that failed after it was made
 * (refundFailure.ts): the resident's balance, the payment record, the owners'
 * notice claim and the app's audit record.
 *
 * charge.refunded put the refund back on the resident's rent balance when the
 * refund was created (refundRestore.ts), pending or not. When it fails the
 * resident got nothing back, so that restore is undone: the balance is
 * reconciled to the live refunded total, the charge's refunds that didn't
 * fail or get canceled, read fresh from Stripe (refundFailure.ts):
 * `refundRestoredCents` becomes what that total restores, under the cap
 * shared with disputes, and `rentOwed` moves by the difference. Each failed
 * refund is applied once: `payments.refundFailures.{refundId}` records it,
 * with the owners' notice claim (epoch ms, as paymentDisputeRecord does) and
 * whether it was told.
 *
 * Ordering against charge.refunded, which restores from its payload:
 * - `refundRestoreAsOfMs` is when the reconcile's Stripe read started. A
 *   charge.refunded created at least a second before it (event.created has
 *   one-second resolution) is skipped: its amount_refunded may still count
 *   the failed refund, and the live read already covered it.
 * - `refundRestoreEventMs` is the latest restore's event time, rounded up to
 *   the next second. A reconcile whose read started before it is stale (a
 *   refund it didn't see may have been restored since) and reads again.
 */
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';

/** How long a claimed notice stays claimed if its event dies before releasing it. */
export const FAILURE_NOTICE_CLAIM_MS = 10 * 60 * 1000;

export type FailureNotice = 'due' | 'held' | 'notDue';

export interface FailureRecord {
  /** The payment record exists (a rent payment); otherwise nothing was written. */
  found: boolean;
  houseId: string | null;
  paidAt: Date | null;
  /** What came off the resident's balance for this refund (recorded once). */
  takenBackCents: number;
  /** What the house was paid back for it (recorded once). */
  returnedCents: number;
  notice: FailureNotice;
  /** The live read predates a restore: read Stripe again and retry. */
  stale: boolean;
}

const NOT_FOUND: FailureRecord = {
  found: false,
  houseId: null,
  paidAt: null,
  takenBackCents: 0,
  returnedCents: 0,
  notice: 'notDue',
  stale: false,
};

const toDate = (v: unknown): Date | null => {
  const d = (v as { toDate?: () => Date } | null)?.toDate?.();
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
};

/** Stripe ids are [A-Za-z0-9_]; anything else would write a wrong field path. */
export const safeRefundId = (id: string): boolean => /^[A-Za-z0-9_]+$/.test(id);

/**
 * Applies a failed refund to the payment record once, and claims the owners'
 * notice when it is still owed. One transaction.
 */
export async function recordFailedRefund(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  refund: { id: string; amount: number; status?: string | null; failure_reason?: string | null },
  live: { refundedCents: number; returnedCents: number; readAtMs: number },
  nowMs: number = Date.now(),
): Promise<FailureRecord> {
  if (!safeRefundId(refund.id)) return NOT_FOUND;
  const key = `refundFailures.${refund.id}`;
  const paymentRef = db.collection('payments').doc(paymentIntentId);
  return db.runTransaction(async (txn) => {
    const payment = await txn.get(paymentRef);
    if (!payment.exists) {
      logger.warn('refundFailure: no payment record for the charge; rent left alone', {
        paymentIntentId,
        refundId: refund.id,
      });
      return NOT_FOUND;
    }
    const houseId = typeof payment.get('houseId') === 'string' ? payment.get('houseId') : null;
    const paidAt = toDate(payment.get('createdAt'));
    const marker = payment.get(key) as Record<string, unknown> | undefined;

    if (marker) {
      const claim = marker.noticeClaimedAt;
      const claimLive = typeof claim === 'number' && nowMs - claim < FAILURE_NOTICE_CLAIM_MS;
      const notice: FailureNotice =
        marker.noticeSent === true ? 'notDue' : claimLive ? 'held' : 'due';
      const recordedReturn = Number(marker.houseReturnedCents ?? 0);
      // A reversal made after an earlier delivery found nothing to pay back.
      const returnedCents = Math.max(recordedReturn, live.returnedCents);
      const changes = {
        ...(notice === 'due' ? { [`${key}.noticeClaimedAt`]: nowMs } : {}),
        ...(returnedCents > recordedReturn ? { [`${key}.houseReturnedCents`]: returnedCents } : {}),
      };
      // Firestore refuses an update with no field: a repeated event changes nothing.
      if (Object.keys(changes).length > 0) txn.update(paymentRef, changes);
      return {
        found: true,
        houseId,
        paidAt,
        takenBackCents: Number(marker.rentTakenBackCents ?? 0),
        returnedCents,
        notice,
        stale: false,
      };
    }

    const restoredAt = Number(payment.get('refundRestoreEventMs'));
    if (Number.isFinite(restoredAt) && restoredAt > live.readAtMs) {
      return { ...NOT_FOUND, found: true, houseId, paidAt, stale: true };
    }

    // Reads before writes: the resident's guest record, if rent was applied.
    const guestId = payment.get('guestId');
    const guestRef =
      payment.get('rentApplied') === true && typeof guestId === 'string' && guestId
        ? db.collection('guests').doc(guestId)
        : null;
    const guestExists = guestRef ? (await txn.get(guestRef)).exists : false;

    const already = Number(payment.get('refundRestoredCents') ?? 0);
    let restoredNow = already;
    if (guestRef && guestExists) {
      const applied = Number(payment.get('rentAppliedAmountCents') ?? payment.get('amount') ?? 0);
      const byDisputes = Number(payment.get('disputeRestoredCents') ?? 0);
      restoredNow = Math.min(Math.max(0, live.refundedCents), Math.max(0, applied - byDisputes));
      const delta = restoredNow - already;
      if (delta !== 0) {
        txn.update(guestRef, { rentOwed: admin.firestore.FieldValue.increment(delta) });
      }
    }
    const takenBackCents = Math.max(0, already - restoredNow);
    txn.update(paymentRef, {
      refundedAmountCents: Math.max(0, live.refundedCents),
      refundRestoredCents: restoredNow,
      refundRestoreAsOfMs: live.readAtMs,
      [key]: {
        amountCents: refund.amount,
        // checkPaymentRecord refuses another refund of a payment whose refund failed.
        refundStatus: refund.status ?? null,
        failureReason: refund.failure_reason ?? null,
        rentTakenBackCents: takenBackCents,
        houseReturnedCents: live.returnedCents,
        recordedAt: admin.firestore.FieldValue.serverTimestamp(),
        noticeClaimedAt: nowMs,
      },
    });
    return {
      found: true,
      houseId,
      paidAt,
      takenBackCents,
      returnedCents: live.returnedCents,
      notice: 'due',
      stale: false,
    };
  });
}

/** Records the owners' notice as told (or undeliverable to anyone). */
export async function markFailureNoticeSent(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  refundId: string,
  outcome: string,
): Promise<void> {
  if (!safeRefundId(refundId)) return;
  await db
    .collection('payments')
    .doc(paymentIntentId)
    .update({
      [`refundFailures.${refundId}.noticeSent`]: true,
      [`refundFailures.${refundId}.noticeOutcome`]: outcome,
      [`refundFailures.${refundId}.noticeClaimedAt`]: null,
    });
}

/** Gives the notice claim back after a failed push, so the event's retry sends it. */
export async function releaseFailureNotice(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  refundId: string,
): Promise<void> {
  if (!safeRefundId(refundId)) return;
  await db
    .collection('payments')
    .doc(paymentIntentId)
    .update({ [`refundFailures.${refundId}.noticeClaimedAt`]: null });
}

/**
 * Marks the app's audit record (rentRefunds/{paymentId}_{requestId}, named by
 * the refund's metadata) `refund_failed`. A Dashboard refund has no record.
 * Only a record that names this refund, or none yet (a crashed attempt), is
 * changed.
 */
export async function markRentRefundFailed(
  db: admin.firestore.Firestore,
  refund: {
    id: string;
    status: string | null;
    failure_reason?: string | null;
    metadata?: Record<string, string> | null;
  },
): Promise<boolean> {
  const paymentId = refund.metadata?.paymentId;
  const requestId = refund.metadata?.refundRequestId;
  if (!paymentId || !requestId) return false;
  const ref = db.collection('rentRefunds').doc(`${paymentId}_${requestId}`);
  return db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    if (!snap.exists) return false;
    const recorded = snap.get('refundId');
    if (recorded !== undefined && recorded !== refund.id) {
      logger.warn('refundFailure: audit record names another refund; left alone', {
        refundId: refund.id,
        paymentId,
      });
      return false;
    }
    txn.update(ref, {
      status: 'refund_failed',
      refundId: refund.id,
      refundStatus: refund.status ?? 'failed',
      // Stripe's failure codes are fixed enums (no customer data).
      refundFailureReason: refund.failure_reason ?? null,
      refundFailedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return true;
  });
}

/**
 * Whether a charge.refunded payload predates the last failed-refund
 * reconcile, so its amount_refunded may still count a refund that failed.
 * event.created is whole seconds: only an event a full second before the
 * reconcile's read counts as older.
 */
export function refundEventSuperseded(
  payment: { get: (field: string) => unknown } | null,
  eventCreated: number | undefined,
): boolean {
  if (eventCreated === undefined || !payment) return false;
  const asOfMs = Number(payment.get('refundRestoreAsOfMs'));
  return Number.isFinite(asOfMs) && (eventCreated + 1) * 1000 <= asOfMs;
}

/** refundEventSuperseded for a payment by id; no read without an event time. */
export async function refundEventSupersededFor(
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  eventCreated: number | undefined,
): Promise<boolean> {
  if (eventCreated === undefined) return false;
  const snap = await db.collection('payments').doc(paymentIntentId).get();
  return refundEventSuperseded(snap.exists ? snap : null, eventCreated);
}
