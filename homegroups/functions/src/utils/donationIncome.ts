import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import type Stripe from "stripe";
import { db } from "./firebase";

/** gRPC ALREADY_EXISTS, as thrown by DocumentReference.create(). */
const ALREADY_EXISTS = 6;

/** One income transaction per PaymentIntent. */
export const donationIncomeId = (paymentIntentId: string) =>
  `stripe_${paymentIntentId}`;

/**
 * Credits a group's treasury for a succeeded card donation: one income
 * transaction in the top-level `transactions` collection, which
 * onTransactionWrite folds into treasury_overviews/{groupId} (what the
 * Treasury screen, trends and reports read). This is the only place a card
 * donation is credited; the app no longer writes the treasury.
 *
 * The id comes from the PaymentIntent and the write is create(), so a
 * redelivered or retried event cannot record it twice. The amount is what
 * Stripe charged, in dollars like every other transaction. Members can read
 * transactions, so the record does not name the donor (the donation doc,
 * readable only by the donor and admins/treasurers, keeps userId).
 *
 * Resolves true when it recorded the income, false when it was already
 * recorded or the intent is not a USD charge with a positive amount.
 */
export async function recordDonationIncome(
  paymentIntent: Stripe.PaymentIntent,
  groupId: string,
  donationId?: string,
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
  try {
    await ref.create({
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
      ...(donationId ? { donationId } : {}),
    });
    return true;
  } catch (error: unknown) {
    if ((error as { code?: unknown })?.code === ALREADY_EXISTS) {
      logger.info("Donation income already recorded", { groupId });
      return false;
    }
    throw error;
  }
}
