import { onCall, HttpsError } from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import {
  stripe,
  productIdGroup,
  getDefaultPriceForProduct,
  assertGroupPriceIsAnnual,
} from "../utils/stripe";
import { requireAuth } from "../utils/callableWrapper";

interface GroupSubscriptionPrice {
  unitAmount: number; // in the currency's smallest unit, e.g. cents
  currency: string;
  interval: "year";
}

/**
 * The annual price group checkout charges (the group product's default
 * price), so clients show the live amount instead of a hard-coded one.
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
      const priceId = await getDefaultPriceForProduct(productIdGroup);
      const price = await stripe.prices.retrieve(priceId);
      assertGroupPriceIsAnnual(price);
      if (typeof price.unit_amount !== "number") {
        throw new Error(`Stripe price ${price.id} has no fixed unit_amount`);
      }
      return {
        unitAmount: price.unit_amount,
        currency: price.currency,
        interval: "year",
      };
    } catch (error) {
      logger.error("Error in getGroupSubscriptionPrice:", error);
      throw new HttpsError(
        "internal",
        "Failed to load the group subscription price.",
      );
    }
  },
);
