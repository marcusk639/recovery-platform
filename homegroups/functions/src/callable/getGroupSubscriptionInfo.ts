import {
  onCall,
  CallableRequest,
  HttpsError,
} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { db } from "../utils/firebase";
import type Stripe from "stripe";
import { stripe, productIdGroup } from "../utils/stripe";
import { requireAuth } from "../utils/callableWrapper";
import { logFailure } from "../utils/logFailure";

interface GetSubscriptionInfoData {
  groupId: string;
}

// CONTRACT: read by the web Billing page (web/src/lib/groupPrice.js,
// planPriceOf), which shows it as the group's plan.
interface PlanPrice {
  unitAmount: number; // in cents, for the whole subscription item
  currency: string;
  interval: string;
}

const productOf = (item: Stripe.SubscriptionItem) =>
  typeof item.price.product === "string"
    ? item.price.product
    : item.price.product?.id;

/**
 * What the group pays on its own subscription: the item on the price the
 * group recorded, else on the group product, else the only item. Null when
 * that price has no fixed amount or bills every few intervals, so nothing
 * guesses at a figure.
 */
function groupPlanPrice(
  subscription: Stripe.Subscription,
  recordedPriceId: unknown,
): PlanPrice | null {
  const items = subscription.items?.data ?? [];
  const item =
    items.find((candidate) => candidate.price.id === recordedPriceId) ??
    items.find((candidate) => productOf(candidate) === productIdGroup) ??
    (items.length === 1 ? items[0] : undefined);
  const price = item?.price;
  if (
    typeof price?.unit_amount !== "number" ||
    !price.recurring?.interval ||
    (price.recurring.interval_count ?? 1) !== 1
  ) {
    return null;
  }
  return {
    unitAmount: price.unit_amount * (item?.quantity ?? 1),
    currency: price.currency,
    interval: price.recurring.interval,
  };
}

export const getGroupSubscriptionInfo = onCall(
  async (request: CallableRequest<GetSubscriptionInfoData>) => {
    const { groupId } = request.data;
    const userId = requireAuth(request);

    if (!groupId) {
      throw new HttpsError("invalid-argument", "Group ID is required.");
    }

    try {
      const groupRef = db.collection("groups").doc(groupId);
      const groupSnap = await groupRef.get();

      if (!groupSnap.exists) {
        throw new HttpsError("not-found", "Group not found.");
      }

      const groupData = groupSnap.data()!;
      const admins = groupData.admins || [];

      if (!admins.includes(userId)) {
        throw new HttpsError(
          "permission-denied",
          "Only group admins can view subscription information.",
        );
      }

      const memberCount = groupData.memberCount || 0;
      const subscriptionId = groupData.stripeSubscriptionId;
      const subscriptionStatus = groupData.subscriptionStatus;
      const stripeCustomerId = groupData.stripeCustomerId;

      let subscriptionDetails = null;
      let customerDetails = null;
      let planPrice: PlanPrice | null = null;

      // Get subscription details from Stripe if subscription exists
      if (subscriptionId) {
        try {
          const subscription = await stripe.subscriptions.retrieve(
            subscriptionId,
            {
              expand: ["items", "latest_invoice"],
            },
          );

          planPrice = groupPlanPrice(
            subscription,
            groupData.stripePriceIdGroup,
          );
          subscriptionDetails = {
            id: subscription.id,
            status: subscription.status,
            currentPeriodStart: (subscription as any).current_period_start,
            currentPeriodEnd: (subscription as any).current_period_end,
            cancelAtPeriodEnd: subscription.cancel_at_period_end,
            items: subscription.items.data.map((item) => ({
              id: item.id,
              priceId: item.price.id,
              quantity: item.quantity,
              unitAmount: item.price.unit_amount,
              currentPeriodStart: item.current_period_start,
              currentPeriodEnd: item.current_period_end,
            })),
            latestInvoice: subscription.latest_invoice
              ? {
                  id: (subscription.latest_invoice as any).id,
                  amountPaid: (subscription.latest_invoice as any).amount_paid,
                  status: (subscription.latest_invoice as any).status,
                }
              : null,
          };
        } catch (stripeError) {
          logFailure(
            `Error fetching subscription ${subscriptionId}:`,
            stripeError,
          );
        }
      }

      // Get customer details from Stripe if customer exists
      if (stripeCustomerId) {
        try {
          const customer = await stripe.customers.retrieve(stripeCustomerId);
          customerDetails = {
            id: customer.id,
            email: (customer as any).email,
            name: (customer as any).name,
          };
        } catch (stripeError) {
          logFailure(
            `Error fetching customer ${stripeCustomerId}:`,
            stripeError,
          );
        }
      }

      // Kept for older clients: the plan's yearly USD amount in dollars, or
      // null when the group has no such plan.
      const annualCost =
        planPrice?.currency === "usd" && planPrice.interval === "year"
          ? planPrice.unitAmount / 100
          : null;

      return {
        groupId,
        memberCount,
        subscriptionStatus,
        annualCost,
        planPrice,
        subscriptionDetails,
        customerDetails,
        hasActiveSubscription: subscriptionStatus === "active",
        canCreateSubscription:
          !subscriptionId || subscriptionStatus === "canceled",
      };
    } catch (error: any) {
      if (error instanceof HttpsError) {
        throw error;
      }

      logFailure(
        `Error getting subscription info for group ${groupId}:`,
        error,
      );

      throw new HttpsError(
        "internal",
        "Failed to get subscription information.",
      );
    }
  },
);
