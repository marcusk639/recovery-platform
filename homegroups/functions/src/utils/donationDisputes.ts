import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import type Stripe from "stripe";
import { db } from "./firebase";
import {
  AwaitingCreditError,
  recordDispute,
  syncChargeReversals,
} from "./donationReversals";
import { alertSuperAdminsOfDispute } from "./disputeAlert";

const chargeIdOf = (dispute: Stripe.Dispute) =>
  typeof dispute.charge === "string" ? dispute.charge : dispute.charge?.id;

/**
 * Books a dispute from Stripe's current state of its charge (see
 * syncChargeReversals). A connected account's dispute is only recorded:
 * donations are destination charges on the platform account.
 */
async function bookDispute(
  dispute: Stripe.Dispute,
  connectedAccountId?: string,
): Promise<void> {
  const chargeId = chargeIdOf(dispute);
  if (connectedAccountId || !chargeId) {
    await recordDispute(dispute, null);
    return;
  }
  await syncChargeReversals(chargeId);
}

/**
 * Emails the super admins once per dispute. If none could be emailed it
 * logs an error and marks the record, but never fails the event: the
 * endpoint also carries subscription and donation events, and Stripe
 * disables an endpoint that keeps failing. (Stripe also emails the
 * account's own users about every dispute.)
 */
async function alertOnce(dispute: Stripe.Dispute): Promise<void> {
  const ref = db.collection("stripe_disputes").doc(dispute.id);
  const record = (await ref.get()).data();
  if (record?.alertSentAt) return;
  const sent = await alertSuperAdminsOfDispute(
    dispute,
    record?.groupId ?? null,
  );
  const at = admin.firestore.FieldValue.serverTimestamp();
  if (sent === 0) {
    logger.error("DISPUTE ALERT NOT SENT: respond in the Stripe dashboard", {
      disputeId: dispute.id,
    });
    await ref.set({ alertFailedAt: at }, { merge: true });
    return;
  }
  await ref.set({ alertSentAt: at }, { merge: true });
}

/**
 * charge.dispute.created: records the dispute, flags the donation and
 * emails the platform's super admins, who have until the evidence due date
 * to respond. The treasury changes only if the dispute is lost.
 */
export async function handleDisputeCreated(
  dispute: Stripe.Dispute,
  connectedAccountId?: string,
): Promise<void> {
  logger.error("CHARGEBACK ALERT: Dispute created", {
    disputeId: dispute.id,
    amount: dispute.amount,
    reason: dispute.reason,
  });
  // The alert must not wait on the treasury: if booking fails (say the
  // donation's credit has not landed yet), record the dispute, alert, and
  // fail the event so Stripe retries the booking.
  let bookingError: unknown;
  try {
    await bookDispute(dispute, connectedAccountId);
  } catch (error) {
    bookingError = error;
    const groupId = error instanceof AwaitingCreditError ? error.groupId : null;
    await recordDispute(dispute, groupId);
  }
  await alertOnce(dispute);
  if (bookingError) throw bookingError;
}

/**
 * charge.dispute.closed: a lost dispute returned the donation to the donor,
 * so it comes out of the treasury; won or closed with a warning, it stays.
 */
export async function handleDisputeClosed(
  dispute: Stripe.Dispute,
  connectedAccountId?: string,
): Promise<void> {
  await bookDispute(dispute, connectedAccountId);
}
