import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import type Stripe from "stripe";
import { db } from "./firebase";
import { stripe } from "./stripe";
import { donationIncomeId } from "./donationIncome";

/** Treasury entry for a donation's refunds, kept equal to their total. */
export const donationRefundId = (paymentIntentId: string) =>
  `stripe_refund_${paymentIntentId}`;

/** Treasury entry for a donation's lost disputes. */
export const donationChargebackId = (paymentIntentId: string) =>
  `stripe_dispute_${paymentIntentId}`;

/** Refund statuses whose money has left, or is leaving, the platform. */
const MONEY_OUT = new Set(["succeeded", "pending"]);
const SYNC_ATTEMPTS = 3;
// How long after payment a reversal waits for the donation's credit
// (normally seconds; this covers an outage of the success event).
export const CREDIT_WAIT_SECONDS = 24 * 60 * 60;
const now = () => admin.firestore.FieldValue.serverTimestamp();

type Donation = {
  groupId: string;
  paymentIntent: Stripe.PaymentIntent;
  ref?: admin.firestore.DocumentReference;
  status?: string;
  amount?: number;
  /** Whether an income record exists for the intent, matching or not. */
  hasIncome: boolean;
  /** What the treasury was credited for this donation, in cents (0 if not). */
  creditedCents: number;
};

type StripeState = {
  refundedCents: number;
  lostCents: number;
  disputes: Stripe.Dispute[];
};

const idOf = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);

/**
 * The card donation behind a PaymentIntent, or null when the intent is not
 * one (a subscription charge needs no treasury entry: group status follows
 * the subscription events).
 */
async function findDonation(
  paymentIntent: Stripe.PaymentIntent,
): Promise<Donation | null> {
  const { type, groupId } = paymentIntent.metadata ?? {};
  if (type !== "group_donation" || !groupId) return null;
  const [donations, income] = await Promise.all([
    db
      .collection("groups")
      .doc(groupId)
      .collection("donations")
      .where("transactionId", "==", paymentIntent.id)
      .limit(1)
      .get(),
    db.collection("transactions").doc(donationIncomeId(paymentIntent.id)).get(),
  ]);
  const donation = donations.empty ? undefined : donations.docs[0];
  const credit = income.exists ? income.data() : undefined;
  return {
    groupId,
    paymentIntent,
    ref: donation?.ref,
    status: donation?.data()?.status,
    amount: donation?.data()?.amount,
    hasIncome: income.exists,
    creditedCents:
      credit?.groupId === groupId ? Math.round((credit.amount ?? 0) * 100) : 0,
  };
}

/**
 * Whether payment_intent.succeeded will still credit this donation (it
 * matches what isCreditableDonation and recordDonationIncome accept): then
 * a reversal must wait for the credit, or it would be skipped for good.
 * An income record that exists but does not match is final, and so is
 * a credit still missing CREDIT_WAIT_SECONDS after payment.
 */
function awaitsCredit(donation: Donation): boolean {
  const { paymentIntent } = donation;
  const age = Date.now() / 1000 - (paymentIntent.created ?? 0);
  return (
    !donation.hasIncome &&
    age < CREDIT_WAIT_SECONDS &&
    paymentIntent.status === "succeeded" &&
    paymentIntent.currency === "usd" &&
    paymentIntent.amount > 0 &&
    donation.amount === paymentIntent.amount
  );
}

async function readStripeState(chargeId: string): Promise<StripeState> {
  const [refunds, disputes] = await Promise.all([
    stripe.refunds
      .list({ charge: chargeId, limit: 100 })
      .autoPagingToArray({ limit: 1000 }),
    stripe.disputes
      .list({ charge: chargeId, limit: 100 })
      .autoPagingToArray({ limit: 100 }),
  ]);
  const sum = (items: { amount: number }[]) =>
    items.reduce((total, item) => total + item.amount, 0);
  return {
    refundedCents: sum(refunds.filter((r) => MONEY_OUT.has(r.status ?? ""))),
    lostCents: sum(disputes.filter((d) => d.status === "lost")),
    disputes,
  };
}

const sameState = (a: StripeState, b: StripeState) =>
  a.refundedCents === b.refundedCents &&
  a.lostCents === b.lostCents &&
  a.disputes.map((d) => `${d.id}:${d.status}`).join() ===
    b.disputes.map((d) => `${d.id}:${d.status}`).join();

/**
 * Makes transactions/{id} an expense of `cents`, or removes it at 0.
 * onTransactionWrite applies the difference to the treasury, so writing the
 * current total is safe to repeat and to receive out of order.
 */
async function setEntry(
  id: string,
  donation: Donation,
  cents: number,
  labels: { category: string; description: string },
): Promise<void> {
  const ref = db.collection("transactions").doc(id);
  const snapshot = await ref.get();
  const amount = cents / 100;
  if (amount <= 0) {
    if (snapshot.exists) await ref.delete();
  } else if (!snapshot.exists) {
    await ref.create({
      id,
      groupId: donation.groupId,
      type: "expense",
      amount,
      ...labels,
      createdBy: "stripe",
      createdAt: now(),
      source: "stripe",
      paymentIntentId: donation.paymentIntent.id,
      donationId: donation.ref?.id ?? null,
    });
  } else if (snapshot.data()?.amount !== amount) {
    await ref.update({ amount, updatedAt: now() });
  }
}

/**
 * Books Stripe's current refunds and lost disputes against the donation's
 * credit: together they never take out more than it put in.
 */
async function writeReversals(donation: Donation, state: StripeState) {
  const refund = Math.min(state.refundedCents, donation.creditedCents);
  const chargeback = Math.min(state.lostCents, donation.creditedCents - refund);
  await setEntry(
    donationRefundId(donation.paymentIntent.id),
    donation,
    refund,
    {
      category: "donation refund",
      description: "Card donation refunded (Stripe)",
    },
  );
  await setEntry(
    donationChargebackId(donation.paymentIntent.id),
    donation,
    chargeback,
    {
      category: "donation chargeback",
      description: "Card donation charged back (Stripe)",
    },
  );
  if (!donation.ref) return;

  // Only a refund moves the status; a partial one leaves pending or failed
  // alone, and a failed refund returns "refunded" to "completed".
  const full = state.refundedCents >= donation.paymentIntent.amount;
  const status = full
    ? "refunded"
    : donation.status === "refunded"
      ? "completed"
      : undefined;
  const latest = [...state.disputes].sort((a, b) => b.created - a.created)[0];
  await donation.ref.update({
    amountRefunded: state.refundedCents,
    ...(status ? { status } : {}),
    ...(latest ? { disputeId: latest.id, disputeStatus: latest.status } : {}),
    reversalsSyncedAt: now(),
  });
  donation.status = status ?? donation.status;
}

/** Thrown so Stripe retries a reversal until the donation is credited. */
export class AwaitingCreditError extends Error {
  constructor(readonly groupId: string) {
    super("Donation not credited yet; Stripe retries the event");
  }
}

/** stripe_disputes/{id}: the dispute as Stripe last reported it. */
export async function recordDispute(
  dispute: Stripe.Dispute,
  groupId: string | null,
): Promise<void> {
  await db
    .collection("stripe_disputes")
    .doc(dispute.id)
    .set(
      {
        disputeId: dispute.id,
        chargeId: idOf(dispute.charge),
        paymentIntentId: idOf(dispute.payment_intent),
        ...(groupId ? { groupId } : {}),
        amount: dispute.amount,
        currency: dispute.currency,
        reason: dispute.reason,
        status: dispute.status,
        created: dispute.created ?? null,
        updatedAt: now(),
      },
      { merge: true },
    );
}

/**
 * Re-reads a charge's refunds and disputes from Stripe and books them: the
 * donation's refund and chargeback entries, its status, and the dispute
 * records. Every refund and dispute event lands here, so events may arrive
 * in any order or more than once. If Stripe's state changes while this
 * writes (another refund at the same moment), it writes again.
 */
export async function syncChargeReversals(chargeId: string): Promise<void> {
  const charge = await stripe.charges.retrieve(chargeId, {
    expand: ["payment_intent"],
  });
  const intent = charge.payment_intent;
  const donation =
    intent && typeof intent !== "string" ? await findDonation(intent) : null;
  if (donation && awaitsCredit(donation)) {
    logger.warn("Donation reversal waits for its credit", {
      groupId: donation.groupId,
    });
    throw new AwaitingCreditError(donation.groupId);
  }
  if (donation && !donation.hasIncome && donation.ref) {
    logger.error("Donation reversal booked against a missing credit", {
      groupId: donation.groupId,
    });
  }

  let state = await readStripeState(chargeId);
  for (let attempt = 1; ; attempt++) {
    for (const dispute of state.disputes) {
      await recordDispute(dispute, donation?.groupId ?? null);
    }
    if (donation) await writeReversals(donation, state);
    const latest = await readStripeState(chargeId);
    if (sameState(state, latest)) break;
    if (attempt >= SYNC_ATTEMPTS) {
      logger.warn("Charge reversals still changing; next event resyncs");
      break;
    }
    state = latest;
  }
  if (donation) {
    logger.info("Donation reversals synced", {
      groupId: donation.groupId,
      refundedCents: state.refundedCents,
      lostCents: state.lostCents,
    });
  }
}

/**
 * charge.refunded, refund.updated, refund.failed. Donations are destination
 * charges on the platform account; a connected account's refund is not ours
 * to book.
 */
export async function handleChargeRefunded(
  chargeId: string,
  connectedAccountId?: string,
): Promise<void> {
  if (connectedAccountId) {
    logger.warn("Refund event from a connected account ignored");
    return;
  }
  await syncChargeReversals(chargeId);
}
