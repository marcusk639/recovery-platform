import { HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import type Stripe from 'stripe';
import { stripe, productIdGroup, getDefaultPriceForProduct, TRIAL_PERIOD_DAYS } from './stripe';
import { logFailure } from './logFailure';
import { type Lease, type LeaseCheck, holdsLease, recordOnLease, renewLease } from './groupCreationAttempt';

/**
 * The Stripe side of createGroupWithSubscription: the customer and
 * subscription a new group is saved with, their reuse when an abandoned
 * attempt is resumed, and their cleanup.
 */

/**
 * Applied to every Stripe call here, so one callable run (at most four Stripe
 * calls) fits well inside its 120 s timeout and its 180 s lease. The client's
 * defaults (80 s, retries) could let a call outlive both.
 */
export const STRIPE_LIMITS = { timeout: 10_000, maxNetworkRetries: 1 };

/** The Stripe objects a group is saved with. */
export type GroupBilling = {
  customerId: string;
  subscriptionId: string;
  status: string;
  itemId: string;
  priceId: string;
  /** This call created the customer (so may delete it if it loses). */
  createdCustomer: boolean;
};

/** What a call holds when it loses its attempt: possibly nothing yet. */
export type OwnBilling = { customerId?: string; subscriptionId?: string; createdCustomer: boolean };

/** Another call took this call's attempt over; it must stop. */
export class LeaseLost extends Error {
  constructor(
    public readonly ours: OwnBilling,
    public readonly check: LeaseCheck,
  ) {
    super('Lease lost');
  }
}

/** subscriptions.create errored, so Stripe may or may not have created it. */
export class SubscriptionOutcomeUnknown extends Error {
  constructor(
    public readonly reason: unknown,
    /** The customer, and with it any subscription, was deleted. */
    public readonly customerDeleted: boolean,
  ) {
    super('Subscription outcome unknown');
  }
}

export const LIVE = new Set(['trialing', 'active']);
/** Statuses that will never bill again. */
export const ENDED = new Set(['canceled', 'incomplete_expired']);

/** Stripe has no such object (already deleted, or never created). */
export const isMissing = (error: unknown): boolean => {
  const { code, statusCode } = (error ?? {}) as { code?: unknown; statusCode?: unknown };
  return code === 'resource_missing' || statusCode === 404;
};

/** Whether a subscription will never bill again (or does not exist). */
export async function subscriptionEnded(subscriptionId: string): Promise<boolean> {
  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, STRIPE_LIMITS);
    return ENDED.has(subscription.status);
  } catch (error) {
    if (isMissing(error)) return true;
    throw error;
  }
}

/** A subscription as the group stores it; `known` overrides its fields. */
function billingOf(
  subscription: Stripe.Subscription,
  createdCustomer: boolean,
  known: { customerId?: string; priceId?: string } = {},
): GroupBilling {
  const item = subscription.items.data[0];
  const customer = subscription.customer;
  return {
    customerId: known.customerId ?? (typeof customer === 'string' ? customer : customer?.id),
    subscriptionId: subscription.id,
    status: subscription.status,
    itemId: item.id,
    priceId: known.priceId ?? item.price?.id,
    createdCustomer,
  };
}

/** Whether a subscription can still carry a group. */
export async function isLive(subscriptionId: string | undefined): Promise<boolean> {
  if (!subscriptionId) {
    return false;
  }
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, STRIPE_LIMITS);
  return LIVE.has(subscription.status);
}

/** The recorded subscription when it is still live, for an attempt resumed. */
async function reusable(subscriptionId: string): Promise<GroupBilling | null> {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId, STRIPE_LIMITS);
  if (!LIVE.has(subscription.status)) {
    logger.info(`Recorded subscription ${subscriptionId} is ${subscription.status}; starting over`);
    return null;
  }
  return billingOf(subscription, false);
}

/**
 * Deletes a customer this flow no longer needs, which also cancels its
 * subscriptions. Never throws; says whether it is gone.
 */
export async function deleteCustomerQuietly(customerId: string): Promise<boolean> {
  try {
    await stripe.customers.del(customerId, STRIPE_LIMITS);
    return true;
  } catch (error) {
    if (isMissing(error)) {
      return true; // already deleted
    }
    logger.error('Could not delete Stripe customer; its subscriptions may bill', {
      customerId,
      error,
    });
    return false;
  }
}

/** canceled (or already gone) | failed (logged) | fenced (lease lost: stopped). */
export type CancelResult = 'canceled' | 'failed' | 'fenced';

/**
 * Cancels a subscription, retrying, and says how it ended. One that is
 * already canceled or gone counts as canceled. The last failure is logged at
 * error level with the subscription ID in context: it is a subscription that
 * may bill with no group.
 */
export async function cancelWithRetry(
  subscriptionId: string,
  /**
   * Renews (and checks) the caller's lease; called before EACH try, so no
   * try starts long after the last renewal. False stops: 'fenced'.
   */
  fence?: () => Promise<boolean>,
  tries = 3,
): Promise<CancelResult> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (fence && !(await fence())) {
      return 'fenced';
    }
    try {
      await stripe.subscriptions.cancel(subscriptionId, STRIPE_LIMITS);
      logger.warn(`Canceled Stripe subscription ${subscriptionId}`);
      return 'canceled';
    } catch (error) {
      if (isMissing(error) || (await subscriptionEnded(subscriptionId).catch(() => false))) {
        return 'canceled';
      }
      if (attempt === tries) {
        logger.error('Could not cancel Stripe subscription; it may bill without a group', {
          subscriptionId,
          error,
        });
      }
    }
  }
  return 'failed';
}

type ObtainArgs = {
  groupId: string;
  userId: string;
  groupName: string;
  email: string;
  paymentMethodId: string;
  stripeKey: string;
  lease: Lease | null;
  /** Recorded by an abandoned earlier call of this attempt. */
  recorded: { customerId?: string; subscriptionId?: string; startOver?: boolean };
};

async function createCustomer(args: ObtainArgs): Promise<string> {
  const { groupId, userId, paymentMethodId } = args;
  try {
    const customer = await stripe.customers.create(
      {
        name: args.groupName,
        email: args.email,
        metadata: { groupId, userId },
        payment_method: paymentMethodId,
        invoice_settings: { default_payment_method: paymentMethodId },
      },
      { idempotencyKey: `${args.stripeKey}-customer`, ...STRIPE_LIMITS },
    );
    logger.info(`Stripe customer ${customer.id} created for user ${userId}`);
    return customer.id;
  } catch (customerError: any) {
    logFailure(`Failed to create Stripe customer:`, customerError);
    if (
      customerError.code === 'resource_missing' &&
      customerError.message.includes('PaymentMethod')
    ) {
      throw new HttpsError(
        'invalid-argument',
        'The provided payment method is invalid or has been deleted. Please add a new payment method and try again.',
      );
    }
    throw new HttpsError('internal', `Failed to create Stripe customer: ${customerError.message}`);
  }
}

/** Stops the call (LeaseLost) unless it still holds its attempt. */
function stopUnlessHeld(check: LeaseCheck, ours: OwnBilling): void {
  if (!check.held) {
    throw new LeaseLost(ours, check);
  }
}

/**
 * The customer and subscription for the group: the live subscription an
 * abandoned attempt recorded, or new ones (flat rate, trial). Each is
 * recorded on the lease as soon as Stripe returns it, and the lease is
 * checked before anything irreversible: deleting the abandoned call's
 * customer, and creating the subscription.
 */
export async function obtainBilling(args: ObtainArgs): Promise<GroupBilling> {
  const { recorded, lease, groupId, userId } = args;
  if (recorded.subscriptionId && !recorded.startOver) {
    const reused = await reusable(recorded.subscriptionId);
    if (reused) {
      return reused;
    }
  }
  const customerId = await createCustomer(args);
  const ours: OwnBilling = { customerId, createdCustomer: true };
  if (recorded.customerId && recorded.customerId !== customerId) {
    // The abandoned call's customer may carry a live subscription nobody
    // recorded; deleting it cancels that. Its record is replaced only once
    // it is gone, so a failed delete never loses the last trace of it.
    stopUnlessHeld(await renewLease(lease), ours);
    if (!(await deleteCustomerQuietly(recorded.customerId))) {
      // Ours: no subscription, recorded nowhere.
      await deleteCustomerQuietly(customerId);
      throw new HttpsError('unavailable', 'Your group may still be being created. Please try again in a moment.');
    }
  }
  stopUnlessHeld(await recordOnLease(lease, { customerId }), ours);

  const priceId = await getDefaultPriceForProduct(productIdGroup);
  logger.info(`Using group price ${priceId} from product ${productIdGroup}`);
  stopUnlessHeld(await holdsLease(lease), ours);
  let subscription: Stripe.Subscription;
  try {
    subscription = await stripe.subscriptions.create(
      {
        customer: customerId,
        items: [{ price: priceId, quantity: 1 }], // Flat rate
        expand: ['latest_invoice.payment_intent'],
        trial_period_days: TRIAL_PERIOD_DAYS,
        metadata: { groupId, userId },
        default_payment_method: args.paymentMethodId,
      },
      { idempotencyKey: `${args.stripeKey}-subscription`, ...STRIPE_LIMITS },
    );
  } catch (error) {
    // A timeout or dropped connection may follow Stripe creating it.
    // Deleting the customer cancels whatever it created, but only while this
    // call still holds the attempt (renew-then-mutate); otherwise it yields.
    stopUnlessHeld(await renewLease(lease), ours);
    throw new SubscriptionOutcomeUnknown(error, await deleteCustomerQuietly(customerId));
  }
  logger.info(
    `Stripe subscription ${subscription.id} created with status ${subscription.status} for user ${userId}`,
  );
  const billing = billingOf(subscription, true, { customerId, priceId });
  stopUnlessHeld(await recordOnLease(lease, { subscriptionId: subscription.id }), billing);
  return billing;
}
