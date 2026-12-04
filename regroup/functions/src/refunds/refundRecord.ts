/**
 * The audit record of a refund made from the app:
 * `rentRefunds/{paymentId}_{requestId}`, server-only (firestore.rules denies
 * every client; mobile/firebase/__tests__/rentRefunds.rules.test.ts).
 *
 * The app makes one requestId per refund it confirms, and sends the same one
 * when it retries, so the record is also what makes the callable idempotent:
 * a request whose refund is recorded returns that refund and never creates
 * another, however much later it is repeated (Stripe's own idempotency keys
 * expire after 24 hours).
 */
import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import type { HouseDelivery } from '../util/staffDelivery';

export const RENT_REFUNDS = 'rentRefunds';

/** Stripe refund statuses in which no money went back to the resident. */
const FAILED_REFUND = new Set(['failed', 'canceled']);
export const refundFailed = (refundStatus: string): boolean => FAILED_REFUND.has(refundStatus);

export interface RefundRequest {
  paymentId: string;
  requestId: string;
  houseId: string;
  amountCents: number;
  reason: string;
  initiatedByUid: string;
}

/** What a completed record holds, as the callable returns it. */
export interface RecordedRefund {
  refundId: string;
  refundStatus: string;
  amountCents: number;
  houseCostCents: number;
}

export type RecordState =
  | { kind: 'new' }
  | { kind: 'pending' }
  | { kind: 'done'; refund: RecordedRefund; ownerNoticeOwed: boolean; marginRecorded: boolean };

export const refundRecordRef = (db: admin.firestore.Firestore, req: RefundRequest) =>
  db.collection(RENT_REFUNDS).doc(`${req.paymentId}_${req.requestId}`);

function stateOf(data: admin.firestore.DocumentData | undefined, req: RefundRequest): RecordState {
  if (!data) return { kind: 'new' };
  if (
    data.paymentId !== req.paymentId ||
    data.houseId !== req.houseId ||
    data.amountCents !== req.amountCents
  ) {
    throw new HttpsError(
      'invalid-argument',
      'This refund request was already used for a different refund. Start the refund again.',
    );
  }
  if (typeof data.refundId !== 'string') return { kind: 'pending' };
  return {
    kind: 'done',
    refund: {
      refundId: data.refundId,
      refundStatus: String(data.refundStatus ?? ''),
      amountCents: data.amountCents,
      houseCostCents: Number(data.houseCostCents ?? 0),
    },
    ownerNoticeOwed: data.ownerNoticeOwed === true && data.ownerNoticeSent !== true,
    marginRecorded: data.marginRecorded === true,
  };
}

/** The record as stored now (no write). */
export async function readRefundRecord(
  db: admin.firestore.Firestore,
  req: RefundRequest,
): Promise<RecordState> {
  const snap = await refundRecordRef(db, req).get();
  return stateOf(snap.exists ? snap.data() : undefined, req);
}

/**
 * Writes the record before Stripe is called, in a transaction, so a crash
 * after Stripe's refund still leaves the request on file for its retry.
 */
export async function claimRefundRecord(
  db: admin.firestore.Firestore,
  req: RefundRequest,
  fields: { chargeId: string; initiatedByTier: string; ownerNoticeOwed: boolean },
): Promise<RecordState> {
  const ref = refundRecordRef(db, req);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const state = stateOf(snap.exists ? snap.data() : undefined, req);
    if (state.kind === 'new') {
      tx.create(ref, {
        ...req,
        ...fields,
        status: 'pending',
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    return state;
  });
}

export async function completeRefundRecord(
  db: admin.firestore.Firestore,
  req: RefundRequest,
  refund: RecordedRefund,
  marginRecorded: boolean,
): Promise<void> {
  await refundRecordRef(db, req).set(
    {
      // A refund Stripe failed or canceled at once is not recorded as made.
      status: refundFailed(refund.refundStatus) ? 'refund_failed' : 'refunded',
      marginRecorded,
      refundId: refund.refundId,
      refundStatus: refund.refundStatus,
      houseCostCents: refund.houseCostCents,
      refundedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

/** Records how the owner's notice went; a sent (or undeliverable) one is never repeated. */
export async function recordOwnerNotice(
  db: admin.firestore.Firestore,
  req: RefundRequest,
  delivery: HouseDelivery,
): Promise<void> {
  await refundRecordRef(db, req).set(
    {
      ownerNoticeOutcome: delivery.outcome,
      ownerNoticeSent: delivery.outcome !== 'failed',
      ownerNoticeAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}
