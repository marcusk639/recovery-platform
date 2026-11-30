/**
 * paymentDisputes/{disputeId}: the platform's record of a dispute on a rent
 * payment. Server-only (no rules match, so every client is denied). Named
 * apart from `disputes` and `house-disputes`, which belong to the house
 * activity-dispute model.
 *
 * One transaction per event upserts the record from the dispute, marks a rent
 * payment `disputed`, and decides whether this stage's notice is still due
 * (paymentDisputeNotice.ts). A stage is added to `noticesSent` only after its
 * push went out (markNoticeSent): a crash in between sends the push again on
 * the retry, which is better than never. Once the record is closed, earlier
 * stages are never told.
 */
import * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { noticeDue, type DisputeStage } from './paymentDisputeNotice';

/** What the handler learned about the disputed payment from its charge. */
export interface DisputePayment {
  chargeId: string;
  paymentIntentId: string | null;
  houseId: string | null;
  /** charge.payment_method_details.type, e.g. card or us_bank_account. */
  method: string | null;
  /** What the dispute reversal took back from the house (0 when none). */
  takenCents: number;
  /**
   * A rent charge (a house transfer or a house/guest in its metadata). Only
   * these touch `payments` and rent; a dispute on an operator's subscription
   * invoice is recorded and nothing else.
   */
  isRent: boolean;
}

/** Statuses after which nothing about the dispute changes. */
export const CLOSED_STATUSES: ReadonlySet<string> = new Set([
  'won',
  'lost',
  'warning_closed',
  'prevented',
]);
const CLOSING_STAGES = new Set(['won', 'lost']);

const recordRef = (db: admin.firestore.Firestore, disputeId: string) =>
  db.collection('paymentDisputes').doc(disputeId);

/** The stored record's status, or null when there is none. */
export async function storedDisputeStatus(
  db: admin.firestore.Firestore,
  disputeId: string,
): Promise<string | null> {
  const snap = await recordRef(db, disputeId).get();
  const status = snap.exists ? snap.data()?.status : null;
  return typeof status === 'string' ? status : null;
}

/** Upserts the record. Returns true when this stage's notice still has to go out. */
export async function recordDisputeStage(
  db: admin.firestore.Firestore,
  dispute: Stripe.Dispute,
  payment: DisputePayment,
  stage: DisputeStage | null,
): Promise<boolean> {
  const ref = recordRef(db, dispute.id);
  const now = admin.firestore.FieldValue.serverTimestamp();
  const dueBy = dispute.evidence_details?.due_by;

  return db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    const stored = snap.exists ? (snap.data() ?? {}) : {};
    const sent: string[] = Array.isArray(stored.noticesSent) ? stored.noticesSent : [];
    const wasClosed = CLOSED_STATUSES.has(stored.status);
    // A late redelivery of an earlier event must not reopen a closed dispute,
    // nor tell the house about a stage that is over.
    const keepClosed = wasClosed && !CLOSED_STATUSES.has(dispute.status);
    const closingNow = CLOSED_STATUSES.has(dispute.status) && !stored.closedAt && !keepClosed;
    const due =
      noticeDue(stage, sent) && (!wasClosed || (stage !== null && CLOSING_STAGES.has(stage)));

    txn.set(
      ref,
      {
        disputeId: dispute.id,
        chargeId: payment.chargeId,
        paymentIntentId: payment.paymentIntentId,
        houseId: payment.houseId,
        amountCents: dispute.amount,
        currency: dispute.currency,
        reason: dispute.reason,
        method: payment.method,
        takenCents: payment.takenCents,
        dueBy:
          typeof dueBy === 'number' ? admin.firestore.Timestamp.fromMillis(dueBy * 1000) : null,
        status: keepClosed ? stored.status : dispute.status,
        updatedAt: now,
        ...(snap.exists ? {} : { createdAt: now, noticesSent: [] }),
        ...(closingNow ? { closedAt: now } : {}),
      },
      { merge: true },
    );
    if (payment.isRent && payment.paymentIntentId) {
      txn.set(
        db.collection('payments').doc(payment.paymentIntentId),
        { disputed: true, updatedAt: now },
        { merge: true },
      );
    }
    return due;
  });
}

/** Records that the stage's push went out. Call only after it did. */
export async function markNoticeSent(
  db: admin.firestore.Firestore,
  disputeId: string,
  stage: DisputeStage,
): Promise<void> {
  await recordRef(db, disputeId).set(
    { noticesSent: admin.firestore.FieldValue.arrayUnion(stage) },
    { merge: true },
  );
}
