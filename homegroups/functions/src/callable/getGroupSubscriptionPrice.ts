import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { productIdGroup } from "../utils/stripe";
import { getGroupAnnualPrice } from "../utils/groupPrice";
import { requireAuth } from "../utils/callableWrapper";

// CONTRACT: the mobile claim modal (groupOverview/useGroupSubscriptionPrice.ts)
// and the web payment page (web/src/lib/groupPrice.js) validate these keys.
interface GroupSubscriptionPrice {
  unitAmount: number; // in cents
  currency: "usd";
  interval: "year";
}

// Stripe SDK errors carry a `type` such as "StripeConnectionError"; our own
// price checks throw plain errors. Logging them apart lets an alert tell
// "Stripe is down" from "the price is misconfigured".
const isStripeError = (error: unknown) =>
  typeof (error as { type?: unknown })?.type === "string" &&
  (error as { type: string }).type.startsWith("Stripe");

/**
 * The full annual group price (the group product's default price) that the
 * claim flow and the web payment page charge, so clients show the live amount
 * instead of a hard-coded one.
 */
export const getGroupSubscriptionPrice = onCall(
  { cpu: 0.5, memory: "256MiB", timeoutSeconds: 30, region: "us-central1" },
  async (request): Promise<GroupSubscriptionPrice> => {
    requireAuth(request);

    if (!productIdGroup) {
      throw new HttpsError(
        "failed-precondition",
        "Stripe product ID for groups is not configured.",
      );
    }

    try {
      const { unitAmount, currency } = await getGroupAnnualPrice();
      return { unitAmount, currency, interval: "year" };
    } catch (error) {
      logger.error(
        isStripeError(error)
          ? "Stripe request for the group price failed:"
          : "Group subscription price is misconfigured:",
        error,
      );
      throw new HttpsError(
        "internal",
        "Failed to load the group subscription price.",
      );
    }
  },
);
