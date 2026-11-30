/**
 * paymentDisputes/{disputeId}: the platform's record of a dispute on a rent
 * payment. Server-only (no rules match, so every client is denied). Named
 * apart from `disputes` and `house-disputes`, which belong to the house
 * activity-dispute model.
 *
 * One transaction per event: it upserts the record from the dispute Stripe
 * sent and decides whether this stage's notice is still due
 * (paymentDisputeNotice.ts). The stages told are kept in `noticesSent`, so
 * created, funds_withdrawn and their redeliveries tell the house once per
 * stage, however they interleave. Then it marks the payment `disputed`, as
 * the handler always has.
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
}

const CLOSED = new Set(['won', 'lost', 'warning_closed']);

/** Upserts the record. Returns true when this stage's notice still has to go out. */
export async function recordDisputeStage(
  db: admin.firestore.Firestore,
  dispute: Stripe.Dispute,
  payment: DisputePayment,
  stage: DisputeStage | null,
): Promise<boolean> {
  const ref = db.collection('paymentDisputes').doc(dispute.id);
  const now = admin.firestore.FieldValue.serverTimestamp();
  const dueBy = dispute.evidence_details?.due_by;

  const due = await db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    const stored = snap.exists ? (snap.data() ?? {}) : {};
    const sent: string[] = Array.isArray(stored.noticesSent) ? stored.noticesSent : [];
    const dueNow = noticeDue(stage, sent);
    // A late redelivery of an earlier event must not reopen a closed dispute.
    const keepClosed = CLOSED.has(stored.status) && !CLOSED.has(dispute.status);
    const closingNow = CLOSED.has(dispute.status) && !stored.closedAt;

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
        noticesSent: dueNow && stage ? [...sent, stage] : sent,
        updatedAt: now,
        ...(snap.exists ? {} : { createdAt: now }),
        ...(closingNow && !keepClosed ? { closedAt: now } : {}),
      },
      { merge: true },
    );
    return dueNow;
  });
  // Idempotent on its own, so outside the transaction (as before this record).
  if (payment.paymentIntentId) {
    await db
      .collection('payments')
      .doc(payment.paymentIntentId)
      .set({ disputed: true, updatedAt: now }, { merge: true });
  }
  return due;
}
