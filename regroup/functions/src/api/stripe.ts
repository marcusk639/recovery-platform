import { logger } from "firebase-functions";
import Stripe from "stripe";
import { STRIPE_API_VERSION } from "../util/stripeApiVersion";
import { LOCKED_CREATE_TIMEOUT_MS } from "../util/checkoutTiming";
import OperatorSubscription from "../entities/OperatorSubscription";
import { User } from "../entities/User";
import { HouseType, TierKey } from "../config";
import {
  resolveTierPriceId,
  BillingInterval,
  storedBillingInterval,
} from "../util/tierPricing";
import { assertPaymentMethodUsable, CHECKOUT_SETUP_PURPOSE } from "./cardValidation";
import {
  discardAbandonedCheckoutCustomers,
  discardCheckoutCustomersQuickly,
} from "./abandonedCheckoutCustomers";
import { authenticatedCheckoutCustomer, SETUP_AUTHENTICATION_WINDOW_MS } from "./checkoutCardSetup";
import { periodEndSeconds } from "../util/subscriptionPeriod";
import { isResourceMissing, isStripeRefusal } from "../util/stripe";
import { operatorStatusFromStripe } from "../webhooks/subscriptionState";
import { HttpsError } from "firebase-functions/v2/https";

/**
 * Trial length for all new subscriptions. Stripe applies trial_period_days
 * at subscription-creation time, so subscriptions already in flight are
 * unaffected and no data migration is needed.
 */
export const TRIAL_PERIOD_DAYS = 7;

// Lazy Proxy — secrets are only available at request time in v2, not at module load.
let _stripe: Stripe | undefined;
export const stripe = new Proxy({} as Stripe, {
  get(_target, prop: string | symbol) {
    if (!_stripe) {
      _stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
        apiVersion: STRIPE_API_VERSION,
      });
    }
    // Cast through unknown so TypeScript accepts the dynamic property access
    // on the Stripe instance, which lacks an index signature by design.
    return (_stripe as unknown as Record<string | symbol, unknown>)[prop];
  },
});

const planIds = {
  house: process.env.STRIPE_HOUSE_PRICE_ID!, // Regroup House — $49/month (prod_UYy6h1eZ5G5WD2)
  guest: process.env.STRIPE_GUEST_PRICE_ID!, // legacy per-guest plan — retained for existing subscribers
};

export const HOUSE_PRICE_ID = process.env.STRIPE_HOUSE_PRICE_ID!;

// ── Bundle-discount coupon IDs ─────────────────────────────────────────────
const bundleCouponIds = {
  bundle3: "regroup-bundle-3",
  bundle5: "regroup-bundle-5",
} as const;

/**
 * Returns the coupon ID that should be applied for the given house count,
 * or null if no discount applies.
 */
export const getBundleCoupon = (houseCount: number): string | null => {
  if (houseCount >= 5) return bundleCouponIds.bundle5;
  if (houseCount >= 3) return bundleCouponIds.bundle3;
  return null;
};

export const OXFORD_PRICE_ID = process.env.STRIPE_OXFORD_PRICE_ID!; // Regroup Oxford — $79/month (prod_UYy6cF0Ccj8fID)

/**
 * Day bucket for idempotency keys. Stripe keys expire after 24h, so a day is the
 * natural granularity: a retry or double-submit within the day is deduped by
 * Stripe, while a genuinely new operation tomorrow is not blocked. Matches the
 * convention rent collection already uses (`${guestId}-${houseId}-${dayKey}`).
 */
const idempotencyDay = (): string => new Date().toISOString().slice(0, 10);

/**
 * One checkout or Reactivate attempt: its idempotency key, and a check run just
 * before Stripe creates the subscription. The callable keys it by its checkout
 * lock's time and checks it still holds that lock, so an attempt that outlived
 * its lock (a timed-out request whose code resumed) can't create a subscription
 * beside the retry that took the lock over. A key per attempt, not per day: a
 * declined card or a reversed checkout deletes the customer, and a day key
 * handed the retry that deleted customer until the next UTC day.
 */
export type StripeAttempt = { key: string; beforeCreate: () => Promise<void> };
const dayAttempt = (): StripeAttempt => ({
  key: idempotencyDay(),
  beforeCreate: async () => undefined,
});

/**
 * Request options for a subscription create made under the checkout lock:
 * one try, bounded, so it is over while the callable still runs and long
 * before the lock can be taken over (util/checkoutTiming). The SDK's defaults
 * (stripe-node 20: an 80 s timeout, 2 retries, Retry-After waits of up to
 * 60 s) let a create finish minutes later, after a retry took the expired
 * lock over and, not seeing it yet, created a second subscription. A timeout
 * is ambiguous, so the lock is kept and the next checkout's Stripe search
 * finds anything it made.
 */
export { LOCKED_CREATE_TIMEOUT_MS };
const lockedCreate = (idempotencyKey: string) => ({
  idempotencyKey,
  timeout: LOCKED_CREATE_TIMEOUT_MS,
  maxNetworkRetries: 0,
});

/**
 * Keys must not contain PII — they are echoed in logs and in Stripe's own
 * request records. Key off ids, never the operator's email.
 */
export const createCustomer = async (
  email: string,
  paymentMethod: string,
  idempotencyKey?: string,
  metadata?: Record<string, string>,
) => {
  const params = {
    // Lowercased: Stripe's customer list filters email case-sensitively, and
    // the lookups that find this customer again (findLiveSubscriptionForUser,
    // api/abandonedCheckoutCustomers.ts) list the lowercased email.
    email: email.toLowerCase(),
    payment_method: paymentMethod,
    invoice_settings: {
      default_payment_method: paymentMethod,
    },
    ...(metadata ? { metadata } : {}),
  };
  // Omit the options object entirely when unkeyed, rather than passing
  // undefined — callers and tests assert on the argument list.
  return idempotencyKey
    ? stripe.customers.create(params, { idempotencyKey })
    : stripe.customers.create(params);
};

export const updatePaymentMethod = async (
  customerId: string,
  paymentMethod: string,
) => {
  const payment = await stripe.paymentMethods.attach(paymentMethod, {
    customer: customerId,
  });
  return stripe.customers.update(customerId, {
    invoice_settings: {
      default_payment_method: payment.id,
    },
  });
};

export const cancelSubscription = async (subscriptionId: string) => {
  return stripe.subscriptions.update(subscriptionId, {
    cancel_at_period_end: true,
  });
};

export const uncancelSubscription = async (subscriptionId: string) => {
  return stripe.subscriptions.update(subscriptionId, {
    cancel_at_period_end: false,
  });
};

export const createSubscription = async (
  customerId: string,
  oxfordEnabled: boolean = false,
  userId?: string,
  idempotencyKey?: string,
) => {
  const params = {
    customer: customerId,
    items: [
      {
        plan: oxfordEnabled ? OXFORD_PRICE_ID : planIds.house,
        quantity: 0,
      },
      {
        plan: planIds.guest,
        quantity: 0,
      },
    ],
    trial_period_days: TRIAL_PERIOD_DAYS,
    // Embed userId at creation so webhook handlers can resolve the operator
    // without an extra Firestore query. Passing it here avoids a second
    // Stripe round-trip that could fail after the subscription is already live.
    ...(userId ? { metadata: { userId } } : {}),
  };
  return idempotencyKey
    ? stripe.subscriptions.create(params, { idempotencyKey })
    : stripe.subscriptions.create(params);
};

/**
 * Tier-based (flat-fee) subscription creation. Unlike createSubscription's
 * two-item house+guest model, this builds a SINGLE line item at the price
 * resolved from the tier config, with a trial (see TRIAL_PERIOD_DAYS). Used only when
 * TIER_BILLING_ENABLED is on. The legacy createSubscription is left untouched
 * for grandfathered subscribers.
 */
export const createTierSubscription = async (
  customerId: string,
  houseType: HouseType,
  tier: TierKey,
  userId?: string,
  billingInterval: BillingInterval = "month",
  idempotencyKey?: string,
) => {
  const price = resolveTierPriceId(houseType, tier, billingInterval);
  const params = {
    customer: customerId,
    items: [{ price, quantity: 1 }],
    trial_period_days: TRIAL_PERIOD_DAYS,
    metadata: {
      ...(userId ? { userId } : {}),
      houseType,
      tier,
      billingInterval,
    },
  };
  return idempotencyKey
    ? stripe.subscriptions.create(params, lockedCreate(idempotencyKey))
    : stripe.subscriptions.create(params);
};

export const createItemsFromMetadata = (
  subscriptionMetdata: OperatorSubscription,
): Stripe.SubscriptionCreateParams.Item[] => {
  const numHouses = Object.keys(subscriptionMetdata.houses).length;
  let numGuests = 0;
  Object.keys(subscriptionMetdata.houses).forEach((houseId) => {
    const house = subscriptionMetdata.houses[houseId];
    numGuests += house.numberOfGuests;
  });
  const housePlanId = subscriptionMetdata.oxfordEnabled
    ? OXFORD_PRICE_ID
    : planIds.house;
  return [
    {
      plan: housePlanId,
      quantity: numHouses,
    },
    {
      plan: planIds.guest,
      quantity: numGuests,
    },
  ];
};

/**
 * Reactivate creates the replacement on the stored customer, which charges its
 * saved card. A customer Stripe no longer has (deleted, say by support) can't
 * be billed. findLiveSubscriptionsForUser counts it as holding nothing, so
 * without this check the create would fail with an error not marked as before
 * any subscription, and the lock would be held until it expires. Refusing here,
 * before anything is created, frees the lock and tells the operator to contact
 * support; the refusal is logged so support can find it. Any other Stripe error
 * is thrown as it is (still before any subscription).
 */
const assertCustomerOnFile = async (customerId: string, userId?: string): Promise<void> => {
  let gone: boolean;
  try {
    gone = (await stripe.customers.retrieve(customerId)).deleted === true;
  } catch (error) {
    if (!isResourceMissing(error)) throw error;
    gone = true;
  }
  if (gone) {
    logger.warn("Reactivate refused: the stored Stripe customer is no longer on file", {
      userId,
      customerId,
    });
    throw new HttpsError(
      "failed-precondition",
      "This plan's billing details are no longer on file, so it can't be restarted. Please contact support.",
    );
  }
};

/**
 * Reactivate's replacement as the operator record holds it: the stored tier
 * plan, on the subscription Stripe created for it.
 */
export const replacementMetadataFrom = (
  subscription: Stripe.Subscription,
  stored: OperatorSubscription,
  customerId: string,
): OperatorSubscription => {
  const houseType = stored.houseType as HouseType;
  const freshMetadata = new OperatorSubscription();
  freshMetadata.houseType = houseType;
  freshMetadata.tier = stored.tier;
  freshMetadata.billingInterval = storedBillingInterval(stored.billingInterval);
  // The replacement replaces the whole plan: left at its default false, an
  // Oxford operator lost the Oxford features they pay for.
  freshMetadata.oxfordEnabled = houseType === "oxford";
  freshMetadata.maxResidents = stored.maxResidents;
  freshMetadata.maxProperties = stored.maxProperties;
  // Replaced with the stored map when written (writeReplacementSubscription).
  freshMetadata.houses = stored.houses ?? {};
  mapSubscriptionToMetadata(subscription, freshMetadata, customerId);
  freshMetadata.subscriptionItemId = subscription.items.data[0].id;
  // Stripe's status (incomplete when the first payment needs action), not an
  // assumed "active"; "cancelling" for one adopted after the operator set it to
  // cancel at period end in the billing portal.
  freshMetadata.status = operatorStatusFromStripe(subscription);
  return freshMetadata;
};

/**
 * Whether a live subscription the record doesn't show is the replacement a
 * Reactivate left when its writes failed after Stripe's create: on the stored
 * customer, with the stored plan's price as its only item. (That it is this
 * operator's, by metadata.userId, findLiveSubscriptionsForUser already checked.)
 * A retry records that one instead of being refused, so the operator isn't
 * left paying for a plan the record calls canceled; any other is refused.
 */
export const isUnrecordedReplacement = (
  live: Stripe.Subscription,
  stored: OperatorSubscription,
): boolean => {
  const customer = typeof live.customer === "string" ? live.customer : live.customer?.id;
  const items = live.items?.data ?? [];
  if (customer !== stored.customerId || items.length !== 1) return false;
  let price: string;
  try {
    price = resolveTierPriceId(
      stored.houseType as HouseType,
      stored.tier as TierKey,
      storedBillingInterval(stored.billingInterval),
    );
  } catch {
    return false;
  }
  return (items[0].price?.id ?? items[0].plan?.id) === price;
};

export const reactivateSubscription = async (
  customerId: string,
  subscriptionMetadata: OperatorSubscription,
  userId?: string,
  // Keyed by day, a restart after the replacement was cancelled the same day
  // got the cancelled subscription back from Stripe. See StripeAttempt.
  attempt: StripeAttempt = dayAttempt(),
): Promise<OperatorSubscription> => {
  // This function creates a subscription unconditionally, so an unkeyed retry is
  // the most direct way to double-bill an operator. Keyed on the customer rather
  // than the old subscription id, which differs between the branches below.
  const reactivateKey = `reactivate-${userId ?? customerId}-${attempt.key}`;
  // Tier model: recreate a single flat-fee line item from the stored tier, and
  // record the single subscriptionItemId. Legacy two-item subscriptions keep the
  // house+guest createItemsFromMetadata path unchanged below.
  if (subscriptionMetadata.tier) {
    const houseType = subscriptionMetadata.houseType as HouseType;
    const tier = subscriptionMetadata.tier as TierKey;
    // The plan restarts on the interval it was on: an annual plan stays annual.
    const billingInterval = storedBillingInterval(subscriptionMetadata.billingInterval);
    let price: string;
    try {
      price = resolveTierPriceId(houseType, tier, billingInterval);
      await assertCustomerOnFile(customerId, userId);
      await attempt.beforeCreate();
    } catch (error) {
      // Before Stripe creates the subscription, so the callable may free the
      // checkout lock.
      throw markedBeforeSubscription(error);
    }
    let subscription: Stripe.Subscription;
    try {
      subscription = await stripe.subscriptions.create(
        {
          customer: customerId,
          items: [{ price, quantity: 1 }],
          ...(userId ? { metadata: { userId } } : {}),
        },
        lockedCreate(`${reactivateKey}-tier`),
      );
    } catch (error) {
      // Refused outright (isStripeRefusal, e.g. an archived price): nothing was
      // created, so the lock may be freed. Anything else may follow one Stripe
      // made. The stored customer is the operator's and is kept.
      throw isStripeRefusal(error) ? markedBeforeSubscription(error) : error;
    }
    return replacementMetadataFrom(subscription, subscriptionMetadata, customerId);
  }

  const subscription = await stripe.subscriptions.create(
    {
      customer: customerId,
      items: createItemsFromMetadata(subscriptionMetadata),
      ...(userId ? { metadata: { userId } } : {}),
    },
    { idempotencyKey: `${reactivateKey}-legacy` },
  );
  const freshMetadata = new OperatorSubscription();
  freshMetadata.oxfordEnabled = subscriptionMetadata.oxfordEnabled;
  mapSubscriptionToMetadata(subscription, freshMetadata, customerId);
  const housePriceId = subscriptionMetadata.oxfordEnabled
    ? OXFORD_PRICE_ID
    : planIds.house;
  subscription.items.data.forEach((item) => {
    if (item.plan.id === planIds.guest) {
      freshMetadata.items.guestItemId = item.id;
    }
    if (item.plan.id === housePriceId) {
      freshMetadata.items.houseItemId = item.id;
    }
  });
  return freshMetadata;
};

export const retrieveSubscription = async (id: string) => {
  return stripe.subscriptions.retrieve(id);
};

export const retrieveCustomer = async (
  id: string,
): Promise<Stripe.Customer> => {
  const customer = await stripe.customers.retrieve(id);
  if (customer.deleted) {
    throw new Error(`Customer ${id} has been deleted`);
  }
  return customer;
};

export const retrievePaymentMethod = async (customerId: string) => {
  try {
    const customer: Stripe.Customer = await retrieveCustomer(customerId);
    const paymentMethod = customer.invoice_settings.default_payment_method;
    return stripe.paymentMethods.retrieve(paymentMethod as string);
  } catch (error) {
    logger.error("Could not retrieve payment method", error);
  }
  return null;
};

export const getSubscriptionItem = async (id: string) => {
  return stripe.subscriptionItems.retrieve(id);
};

export const updateSubscription = async (
  id: string,
  params: Stripe.SubscriptionUpdateParams,
) => {
  return stripe.subscriptions.update(id, params);
};

export const updateSubscriptionItem = async (
  itemId: string,
  _type: keyof typeof planIds,
  quantity: number,
) => {
  // Omit `plan` from the update so Stripe preserves the item's existing price.
  // Passing `plan` here would silently downgrade Oxford ($79) items to house ($49).
  return stripe.subscriptionItems.update(itemId, { quantity });
};

/**
 * Swaps the price on a subscription item. Used exclusively by setOxfordEnabled
 * to toggle between the house plan and the Oxford plan. Unlike updateSubscriptionItem,
 * this deliberately passes `price` because the entire point is to change the plan tier.
 */
export const swapSubscriptionItemPrice = async (
  itemId: string,
  newPriceId: string,
): Promise<Stripe.SubscriptionItem> => {
  return stripe.subscriptionItems.update(itemId, { price: newPriceId });
};

// An Oxford price swap must land on a price with the same billing interval as
// the subscription already has, or an annual plan silently becomes monthly.
// Read it from Stripe: a stored field would be one more thing to keep in sync.
export const getSubscriptionItemInterval = async (
  itemId: string,
): Promise<"month" | "year"> => {
  const item = await stripe.subscriptionItems.retrieve(itemId);
  return item.price?.recurring?.interval === "year" ? "year" : "month";
};

export const updateHouseSubscriptionAmount = async (
  itemId: string,
  quantity: number,
) => {
  return updateSubscriptionItem(itemId, "house", quantity);
};

export const updateGuestSubscriptionAmount = async (
  itemId: string,
  quantity: number,
) => {
  return updateSubscriptionItem(itemId, "guest", quantity);
};

/**
 * Applies the appropriate bundle coupon to a Stripe subscription based on
 * house count. If no discount tier is reached, removes any existing coupon.
 *
 * Coupon tiers:
 *   houseCount >= 5  → regroup-bundle-5  (15% off, forever)
 *   houseCount >= 3  → regroup-bundle-3  (10% off, forever)
 *   houseCount < 3   → no coupon (removes any existing one)
 */
export const applyBundleDiscountToSubscription = async (
  subscriptionId: string,
  houseCount: number,
): Promise<void> => {
  const couponId = getBundleCoupon(houseCount);
  if (couponId) {
    await stripe.subscriptions.update(subscriptionId, {
      discounts: [{ coupon: couponId }],
    });
  } else {
    await removeBundleDiscount(subscriptionId);
  }
};

/**
 * Removes any discount currently applied to a Stripe subscription.
 * Passing an empty array clears all subscription-level discounts.
 */
export const removeBundleDiscount = async (
  subscriptionId: string,
): Promise<void> => {
  await stripe.subscriptions.update(subscriptionId, { discounts: [] });
};

export const mapSubscriptionToMetadata = (
  subscription: Stripe.Subscription,
  metadata: OperatorSubscription,
  customerId: string,
) => {
  // For trialing subscriptions, trial_end is the authoritative period boundary.
  // For active subscriptions, current_period_end is not available at the
  // subscription level in this API version — billing_cycle_anchor is the closest
  // proxy; webhook handlers should overwrite currentPeriodEnd on billing events.
  const periodEnd =
    subscription.status === "trialing" && subscription.trial_end != null
      ? subscription.trial_end
      : subscription.billing_cycle_anchor;
  metadata.currentPeriodEnd = periodEnd * 1000;
  metadata.subscriptionId = subscription.id;
  metadata.customerId = customerId;
};

export const initializeSubscription = async (
  customerId: string,
  oxfordEnabled: boolean = false,
  userId?: string,
): Promise<OperatorSubscription> => {
  const subscription = await createSubscription(
    customerId,
    oxfordEnabled,
    userId,
    `sub-${userId ?? customerId}-${
      oxfordEnabled ? "oxford" : "house"
    }-${idempotencyDay()}`,
  );
  const subscriptionMetadata = new OperatorSubscription();
  subscriptionMetadata.oxfordEnabled = oxfordEnabled;
  mapSubscriptionToMetadata(subscription, subscriptionMetadata, customerId);
  const housePriceId = oxfordEnabled ? OXFORD_PRICE_ID : planIds.house;
  subscription.items.data.forEach((item) => {
    if (item.plan.id === planIds.guest) {
      subscriptionMetadata.items.guestItemId = item.id;
    }
    if (item.plan.id === housePriceId) {
      subscriptionMetadata.items.houseItemId = item.id;
    }
  });
  return subscriptionMetadata;
};

export const initializeCustomer = async (
  email: string,
  paymentMethod: string,
  oxfordEnabled: boolean = false,
  userId?: string,
) => {
  const customer = await createCustomer(email, paymentMethod);
  // Throws (and deletes the customer) before any subscription exists if the card
  // is unusable. The trial means signup itself never charges, so this is the only
  // point at which a dead card can be caught. See api/cardValidation.ts.
  await assertPaymentMethodUsable(stripe, customer.id, paymentMethod);
  return initializeSubscription(customer.id, oxfordEnabled, userId);
};

// Errors initializeTierCustomer and reactivateSubscription threw before any
// subscription could exist (the customer or the card check failed, or Stripe
// refused the create outright, isStripeRefusal). Checkout frees its lock only for these: any other
// error from the create, or after it, doesn't prove there is none.
const beforeSubscriptionErrors = new WeakSet<object>();
const markedBeforeSubscription = (error: unknown): unknown => {
  if (typeof error === "object" && error !== null) beforeSubscriptionErrors.add(error);
  return error;
};
export const failedBeforeSubscription = (error: unknown): boolean =>
  typeof error === "object" && error !== null && beforeSubscriptionErrors.has(error);

const ENDED_STATUSES = new Set(["canceled", "incomplete_expired"]);

/**
 * A customer's subscriptions, or none when Stripe no longer has the customer:
 * deleting a customer cancels its subscriptions, so nothing live is there.
 */
const listSubscriptionsOf = async (customer: string): Promise<Stripe.Subscription[]> => {
  try {
    return (await stripe.subscriptions.list({ customer, status: "all", limit: 20 })).data;
  } catch (error) {
    if (!isResourceMissing(error)) throw error;
    logger.warn("Stored Stripe customer not found; counted as holding no subscription", {
      customerId: customer,
    });
    return [];
  }
};

/**
 * A Stripe subscription for this operator that hasn't ended, or null: checkout's
 * second check, for one the operator record doesn't show (a checkout whose
 * record write failed and could not be cancelled). Every tier subscription
 * carries the operator's userId in its metadata.
 *
 * First the customers with this email and their subscriptions: list calls are
 * consistent, and a retry sends the same email. Then a metadata search, which
 * finds one under another email but can lag writes by a minute or more.
 */
export const findLiveSubscriptionForUser = async (
  userId: string,
  email: string,
  knownCustomerId?: string,
): Promise<Stripe.Subscription | null> =>
  (await liveSubscriptionsFor(userId, email, knownCustomerId, true))[0] ?? null;

/**
 * Every live subscription for this operator, each once: what Reactivate looks
 * for, since it adopts a replacement an earlier attempt left only when that is
 * the one live subscription (two would leave one billing unseen). It lists the
 * stored customer too: Reactivate creates on it, and the email it was made
 * with may not be the account's now.
 */
export const findLiveSubscriptionsForUser = (
  userId: string,
  email: string,
  knownCustomerId?: string,
): Promise<Stripe.Subscription[]> => liveSubscriptionsFor(userId, email, knownCustomerId, false);

const liveSubscriptionsFor = async (
  userId: string,
  email: string,
  knownCustomerId: string | undefined,
  firstOnly: boolean,
): Promise<Stripe.Subscription[]> => {
  if (!/^[A-Za-z0-9_-]+$/.test(userId)) {
    throw new Error("findLiveSubscriptionForUser: unexpected user id");
  }
  const isLive = (sub: Stripe.Subscription) =>
    sub.metadata?.userId === userId && !ENDED_STATUSES.has(sub.status);
  const live = new Map<string, Stripe.Subscription>();
  // As given and lowercased (createCustomer lowercases; older customers kept
  // the case they were made with).
  const emails = [...new Set([email, email.toLowerCase()])];
  const customerIds = new Set<string>();
  for (const address of emails) {
    const customers = await stripe.customers.list({ email: address, limit: 20 });
    for (const c of customers.data) customerIds.add(c.id);
  }
  if (knownCustomerId) customerIds.add(knownCustomerId);
  for (const customer of customerIds) {
    for (const sub of (await listSubscriptionsOf(customer)).filter(isLive)) live.set(sub.id, sub);
    if (firstOnly && live.size > 0) return [...live.values()];
  }
  const found = await stripe.subscriptions.search({
    query: `metadata['userId']:'${userId}'`,
    limit: 20,
  });
  for (const sub of found.data.filter(isLive)) live.set(sub.id, sub);
  return [...live.values()];
};

/**
 * Deletes a customer this checkout made, with its card, when no subscription
 * was made on it and no record names it. Never throws: the checkout's own
 * error is the one to report; a failure is logged for support.
 */
const deleteUnusedCustomer = async (customerId: string, userId: string): Promise<void> => {
  await stripe.customers.del(customerId).catch((delError: unknown) =>
    logger.error("Checkout stopped before its subscription; delete its customer by hand", {
      userId,
      customerId,
      error: delError instanceof Error ? delError.message : String(delError),
    }),
  );
};

/**
 * Checkout's new customer, tagged with the operator and validated by the
 * SetupIntent check (api/cardValidation.ts) before any subscription exists.
 * When the card is unusable the check deletes the customer and throws. When the
 * bank asks for 3-D Secure it keeps the customer for the browser's step and
 * throws the step; a customer left by a step never finished is deleted later
 * (api/abandonedCheckoutCustomers.ts). This checkout first deletes such
 * customers older than the window in which a second call may still use them,
 * so a step under way in another tab is left alone.
 */
const createValidatedCustomer = async (
  email: string,
  paymentMethod: string,
  userId: string,
  attemptKey: string,
): Promise<{ id: string }> => {
  await discardAbandonedCheckoutCustomers(stripe, userId, {
    email,
    createdBefore: Date.now() - SETUP_AUTHENTICATION_WINDOW_MS,
  });
  const customer = await createCustomer(email, paymentMethod, `cust-${userId}-${attemptKey}`, {
    userId,
    purpose: CHECKOUT_SETUP_PURPOSE,
  });
  // Same guard as the legacy path: validate before the subscription exists.
  await assertPaymentMethodUsable(stripe, customer.id, paymentMethod, { authenticateFor: userId });
  return customer;
};

/**
 * After a checkout's record is written: deletes this operator's other checkout
 * customers that never had a subscription, of any age, so a customer left by a
 * 3-D Secure step that was cancelled, failed, or refused on its second call
 * doesn't keep the operator's email and card. Safe at any age now: the record
 * names a plan, so any later checkout, a second call naming one of their
 * SetupIntents included, is refused (`plan-exists`) before Stripe. Best effort
 * and time-capped (api/abandonedCheckoutCustomers.ts), never throws.
 */
export const discardOtherCheckoutCustomers = (
  userId: string,
  email: string,
  subscribedCustomerId: string,
): Promise<number> =>
  discardCheckoutCustomersQuickly(userId, { email, keep: subscribedCustomerId });

/**
 * Tier-model customer initialization. Mirrors initializeCustomer but creates a
 * single-item flat-fee tier subscription and returns the single
 * subscriptionItemId (there is no separate house/guest item in the tier model).
 */
export const initializeTierCustomer = async (
  email: string,
  paymentMethod: string,
  houseType: HouseType,
  tier: TierKey,
  userId: string,
  billingInterval: BillingInterval = "month",
  attempt: StripeAttempt = dayAttempt(),
  // The SetupIntent the browser authenticated (3-D Secure): its customer, made
  // by the first call, is subscribed instead of a new one.
  setupIntentId?: string,
) => {
  // Without these keys a retry inside the attempt (Stripe's own network
  // retries) creates a SECOND real customer and subscription; Firestore keeps
  // whichever finishes last, orphaning the other to bill forever with nothing
  // pointing at it. A second attempt is refused by the checkout lock, and one
  // whose subscription went unrecorded by findLiveSubscriptionForUser.
  let customer: { id: string };
  // When this attempt stops before its subscription, it deletes the customer
  // only if it made that customer itself. A SetupIntent's customer is shared by
  // every call naming that SetupIntent, and another call (one that took the
  // lock over after this one's expired) may have subscribed it. An unused one
  // is deleted later (api/abandonedCheckoutCustomers.ts).
  const deleteIfOwn = (id: string) => (setupIntentId ? undefined : deleteUnusedCustomer(id, userId));
  try {
    customer = setupIntentId
      ? { id: await authenticatedCheckoutCustomer(stripe, setupIntentId, userId) }
      : await createValidatedCustomer(email, paymentMethod, userId, attempt.key);
    try {
      await attempt.beforeCreate();
    } catch (refusal) {
      // No subscription will be made, and no record names this customer:
      // delete it, with the card, rather than leave it in Stripe.
      await deleteIfOwn(customer.id);
      throw refusal;
    }
  } catch (error) {
    // Every error here is before any subscription, the 3-D Secure step's
    // included: the callable frees its lock (the browser step can take longer
    // than the lock lasts) and the second call takes it again.
    throw markedBeforeSubscription(error);
  }
  let subscription: Stripe.Subscription;
  try {
    subscription = await createTierSubscription(
      customer.id,
      houseType,
      tier,
      userId,
      billingInterval,
      // Tier and interval are part of the key: changing plan is a new operation,
      // not a retry of the old one.
      `tiersub-${userId}-${houseType}-${tier}-${billingInterval}-${attempt.key}`,
    );
  } catch (error) {
    // A create Stripe refused outright (isStripeRefusal: an archived or unknown
    // price, say) made no subscription: delete the unused customer and
    // mark it, so the callable frees its lock. Any other error is ambiguous (a
    // timeout or 5xx can follow a subscription Stripe did create): unmarked.
    if (!isStripeRefusal(error)) throw error;
    await deleteIfOwn(customer.id);
    throw markedBeforeSubscription(error);
  }
  // From here an error is ambiguous: a failure reading the result follows a
  // subscription Stripe did create.
  const item = subscription.items.data[0];
  const periodEnd = periodEndSeconds(subscription, item.id);
  return {
    customerId: customer.id,
    subscriptionId: subscription.id,
    subscriptionItemId: item.id,
    status: subscription.status,
    // 0, as on a new OperatorSubscription, if Stripe sent no period end.
    currentPeriodEnd: periodEnd != null ? periodEnd * 1000 : 0,
    houseType,
    tier,
    billingInterval,
    oxfordEnabled: houseType === "oxford",
  };
};

