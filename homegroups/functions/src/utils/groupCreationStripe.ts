import { HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import type { DocumentReference } from 'firebase-admin/firestore';
import type Stripe from 'stripe';
import { stripe, productIdGroup, getDefaultPriceForProduct, TRIAL_PERIOD_DAYS } from './stripe';
import { logFailure } from './logFailure';
import { type Lease, recordOnLease, refuseForeign, replayOf } from './groupCreationAttempt';
import type { HomeGroup } from '../entities/Group';

/**
 * The Stripe side of createGroupWithSubscription: the customer and
 * subscription a new group is saved with, their reuse when an abandoned
 * attempt is resumed, and cleanup when a call fails or loses a race.
 */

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

const LIVE = new Set(['trialing', 'active']);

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

/** The recorded subscription when it is still live, for an attempt resumed. */
async function reusable(subscriptionId: string): Promise<GroupBilling | null> {
  const subscription = await stripe.subscriptions.retrieve(subscriptionId);
  if (!LIVE.has(subscription.status)) {
    logger.info(`Recorded subscription ${subscriptionId} is ${subscription.status}; starting over`);
    return null;
  }
  return billingOf(subscription, false);
}

/** Deletes a customer this flow no longer needs. Never throws. */
export async function deleteCustomerQuietly(customerId: string): Promise<void> {
  try {
    await stripe.customers.del(customerId);
  } catch (error) {
    logFailure(`Error deleting unused Stripe customer ${customerId}:`, error);
  }
}

/**
 * Cancels a subscription, retrying, and says whether it is canceled. The
 * last failure is logged at error level with the subscription ID: it is a
 * subscription that may bill with no group.
 */
export async function cancelWithRetry(subscriptionId: string, tries = 3): Promise<boolean> {
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      await stripe.subscriptions.cancel(subscriptionId);
      logger.warn(`Canceled Stripe subscription ${subscriptionId}`);
      return true;
    } catch (error) {
      if (attempt === tries) {
        logger.error(
          `Could not cancel Stripe subscription ${subscriptionId}; it may bill without a group`,
          error,
        );
      }
    }
  }
  return false;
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
  recorded: { customerId?: string; subscriptionId?: string };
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
      { idempotencyKey: `${args.stripeKey}-customer` },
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

/**
 * The customer and subscription for the group: the live subscription an
 * abandoned attempt recorded, or new ones (flat rate, trial), each recorded
 * on the lease as soon as Stripe returns it.
 */
export async function obtainBilling(args: ObtainArgs): Promise<GroupBilling> {
  const { recorded, lease, groupId, userId } = args;
  if (recorded.subscriptionId) {
    const reused = await reusable(recorded.subscriptionId);
    if (reused) {
      return reused;
    }
  }
  const customerId = await createCustomer(args);
  if (recorded.customerId && recorded.customerId !== customerId) {
    await deleteCustomerQuietly(recorded.customerId);
  }
  await recordOnLease(lease, { customerId });

  const priceId = await getDefaultPriceForProduct(productIdGroup);
  logger.info(`Using group price ${priceId} from product ${productIdGroup}`);
  const subscription = await stripe.subscriptions.create(
    {
      customer: customerId,
      items: [{ price: priceId, quantity: 1 }], // Flat rate
      expand: ['latest_invoice.payment_intent'],
      trial_period_days: TRIAL_PERIOD_DAYS,
      metadata: { groupId, userId },
      default_payment_method: args.paymentMethodId,
    },
    { idempotencyKey: `${args.stripeKey}-subscription` },
  );
  logger.info(
    `Stripe subscription ${subscription.id} created with status ${subscription.status} for user ${userId}`,
  );
  await recordOnLease(lease, { subscriptionId: subscription.id });
  return billingOf(subscription, true, { customerId, priceId });
}

/**
 * Another call for the same attempt (one that resumed this call's lease)
 * saved the group first. Cancels this call's subscription, retrying, and
 * deletes its customer; returns the group that won. If the duplicate cannot
 * be canceled this fails rather than report success over a live duplicate.
 */
export async function settleLostCreateRace(
  groupRef: DocumentReference,
  userId: string,
  winner: HomeGroup,
  ours: GroupBilling,
) {
  const canceled = await cancelWithRetry(ours.subscriptionId);
  // Deleting the customer also cancels its subscriptions: a second chance.
  if (ours.createdCustomer && ours.customerId !== winner.stripeCustomerId) {
    await deleteCustomerQuietly(ours.customerId);
  }
  if (!canceled) {
    throw new HttpsError('internal', 'Failed to create group and subscription.');
  }
  logger.warn(
    `Canceled duplicate subscription ${ours.subscriptionId}: group ${groupRef.id} was saved by a concurrent call`,
  );
  refuseForeign(winner, userId);
  return replayOf(groupRef.id, winner);
}
