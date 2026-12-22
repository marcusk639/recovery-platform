import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import type Stripe from "stripe";
import { db } from "./firebase";

/** gRPC ALREADY_EXISTS, as thrown by DocumentReference.create(). */
const ALREADY_EXISTS = 6;

/** One income transaction per PaymentIntent. */
export const donationIncomeId = (paymentIntentId: string) =>
  `stripe_${paymentIntentId}`;

type DonationSnapshot = { id: string; data(): admin.firestore.DocumentData };

/**
 * Whether a succeeded donation intent may credit the treasury: it came from
 * the platform account (donation intents are destination charges created
 * there; a connected account can create intents with any metadata), and it
 * matches a donation that createStripePaymentIntent created (only it creates
 * donations) for the same number of cents.
 */
export function isCreditableDonation(
  paymentIntent: Stripe.PaymentIntent,
  groupId: string,
  donation: DonationSnapshot | undefined,
  connectedAccountId: string | undefined,
): donation is DonationSnapshot {
  if (connectedAccountId) {
    logger.warn("Donation intent from a connected account not credited", {
      groupId,
    });
    return false;
  }
  if (!donation) {
    logger.warn("Donation intent with no donation record not credited", {
      groupId,
    });
    return false;
  }
  if (donation.data().amount !== paymentIntent.amount) {
    // firestore.rules keep clients off the amount, so this is tampering or
    // a bug, not a race.
    logger.error("Donation intent amount differs from the donation's", {
      groupId,
      donationId: donation.id,
    });
    return false;
  }
  return true;
}

/**
 * Credits a group's treasury for a succeeded card donation: one income
 * transaction in the top-level `transactions` collection, which
 * onTransactionWrite folds into treasury_overviews/{groupId} (what the
 * Treasury screen, trends and reports read). This is the only place a card
 * donation is credited; the app no longer writes the treasury.
 *
 * The id comes from the PaymentIntent and the write is create(), so a
 * redelivered or retried event cannot record it twice; firestore.rules keep
 * clients from writing stripe_* records. The amount is what Stripe charged,
 * in dollars like every other transaction. Members can read transactions,
 * so the record does not name the donor (the donation doc, readable only by
 * the donor and admins/treasurers, keeps userId).
 *
 * Resolves true when it recorded the income, false when it was already
 * recorded or the intent is not a USD charge with a positive amount.
 */
export async function recordDonationIncome(
  paymentIntent: Stripe.PaymentIntent,
  groupId: string,
  donationId: string,
): Promise<boolean> {
  const { id, amount, currency } = paymentIntent;
  if (currency !== "usd" || !Number.isInteger(amount) || amount <= 0) {
    logger.warn("Donation PaymentIntent not credited: unexpected amount", {
      groupId,
      currency,
    });
    return false;
  }

  const ref = db.collection("transactions").doc(donationIncomeId(id));
  const income = {
    id: ref.id,
    groupId,
    type: "income",
    amount: amount / 100,
    category: "donation",
    description: "Card donation (Stripe)",
    createdBy: "stripe",
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    source: "stripe",
    paymentIntentId: id,
    donationId,
  };
  try {
    await ref.create(income);
    return true;
  } catch (error: unknown) {
    if ((error as { code?: unknown })?.code !== ALREADY_EXISTS) {
      throw error;
    }
  }
  const existing = (await ref.get()).data();
  if (existing?.amount !== income.amount || existing?.groupId !== groupId) {
    logger.error("Donation income record does not match its PaymentIntent", {
      groupId,
      transactionId: ref.id,
    });
  } else {
    logger.info("Donation income already recorded", { groupId });
  }
  return false;
}

/**
 * Marks a donation failed unless it already completed: Stripe does not
 * order events, so a payment_intent.payment_failed from an earlier attempt
 * can arrive after the intent succeeded. Resolves whether it marked it.
 */
export async function markDonationFailed(
  donationRef: admin.firestore.DocumentReference,
  failureReason: string,
): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const donation = await tx.get(donationRef);
    if (!donation.exists || donation.data()?.status === "completed") {
      return false;
    }
    tx.update(donationRef, {
      status: "failed",
      failedAt: admin.firestore.FieldValue.serverTimestamp(),
      failureReason,
    });
    return true;
  });
}
