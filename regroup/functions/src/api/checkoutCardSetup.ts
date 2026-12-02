import { logger } from 'firebase-functions';
import { HttpsError } from 'firebase-functions/v2/https';
import type Stripe from 'stripe';
import { isResourceMissing } from '../util/stripe';
import { CHECKOUT_SETUP_PURPOSE } from './cardValidation';
import { CHECKOUT_REFUSAL_MESSAGES } from '../util/checkoutRefusals';
import { stripeErrorLogFields } from '../util/stripeErrorLog';

/**
 * Checkout's second call after the browser's 3-D Secure step. The first
 * call confirmed a SetupIntent on a new customer and the bank asked for
 * authentication (api/cardValidation.ts), so it kept the customer and stopped
 * before any subscription; the browser then authenticated the SetupIntent with
 * stripe.handleNextAction. This decides whether the SetupIntent the client now
 * names may stand in for the card check, and returns its customer, which the
 * subscription is created on. The caller runs it under the checkout lock, after
 * the checkout guard and the unrecorded-subscription check, like any checkout.
 *
 * Stripe's pattern for a SetupIntent confirmed on the server:
 * https://docs.stripe.com/payments/finalize-payments-on-the-server?platform=web&type=setup#next-actions
 */

export type CheckoutSetupClient = Pick<Stripe, 'setupIntents' | 'customers' | 'subscriptions'>;

/** How long after the first call its authenticated SetupIntent may be used. */
export const SETUP_AUTHENTICATION_WINDOW_MS = 60 * 60 * 1000;

/**
 * The named SetupIntent can't stand in for the card check: Stripe doesn't have
 * it, it isn't this operator's checkout SetupIntent, it is too old, its card
 * isn't the one Stripe bills, or its customer was deleted or already had a
 * subscription.
 */
export const CARD_SETUP_UNUSABLE_MESSAGE =
  "We couldn't use this card confirmation, and you have not been charged. Please enter your card again.";

/** The bank's step was not completed (failed, cancelled or never finished). */
export const CARD_NOT_CONFIRMED_MESSAGE =
  "Your bank didn't confirm this card, and you have not been charged. Please try again or use a different card.";

const idOf = (v: string | { id: string } | null | undefined): string | undefined =>
  typeof v === 'string' ? v : (v?.id ?? undefined);

const refuse = (why: string, setupIntentId: string, userId: string): never => {
  logger.warn('Checkout refused the named card confirmation', { userId, setupIntentId, why });
  throw new HttpsError('failed-precondition', CARD_SETUP_UNUSABLE_MESSAGE);
};

const retrieve = async (
  client: CheckoutSetupClient,
  setupIntentId: string,
  userId: string,
): Promise<Stripe.SetupIntent> => {
  try {
    return await client.setupIntents.retrieve(setupIntentId);
  } catch (error) {
    if (!isResourceMissing(error)) throw error;
    return refuse('not-found', setupIntentId, userId);
  }
};

/**
 * Deletes the customer of a SetupIntent the bank never confirmed. Safe: a
 * customer is subscribed only after this module accepted its SetupIntent as
 * `succeeded`, and a SetupIntent never leaves `succeeded`, so this customer has
 * no subscription. Never throws.
 */
const discardUnconfirmedCustomer = async (
  client: CheckoutSetupClient,
  customerId: string,
  userId: string,
): Promise<void> => {
  try {
    await client.customers.del(customerId);
  } catch (error) {
    logger.error('Unconfirmed checkout card: delete its customer by hand', {
      userId,
      customerId,
      ...stripeErrorLogFields(error),
    });
  }
};

/**
 * The customer to subscribe, when the SetupIntent `setupIntentId` names:
 * - is this operator's checkout SetupIntent (server-set metadata; checked
 *   first, so nothing is done to another operator's customer);
 * - was created within the window;
 * - is `succeeded`;
 * - has the customer's default card, which is what Stripe bills (the browser
 *   holds the client secret and could confirm it with another card);
 * - and its customer never had a subscription (assertNeverSubscribed).
 * Otherwise throws failed-precondition before any subscription; only an
 * unconfirmed one's customer is deleted. A Stripe failure other than a missing
 * SetupIntent is rethrown.
 */
export async function authenticatedCheckoutCustomer(
  client: CheckoutSetupClient,
  setupIntentId: string,
  userId: string,
  now: number = Date.now(),
): Promise<string> {
  const setupIntent = await retrieve(client, setupIntentId, userId);
  const customerId = idOf(setupIntent.customer);
  const meta = setupIntent.metadata ?? {};
  if (meta.userId !== userId || meta.purpose !== CHECKOUT_SETUP_PURPOSE || !customerId) {
    return refuse('not-this-checkout', setupIntentId, userId);
  }
  if (now - setupIntent.created * 1000 > SETUP_AUTHENTICATION_WINDOW_MS) {
    // Kept: an old one may be the customer an earlier checkout subscribed.
    return refuse('expired', setupIntentId, userId);
  }
  if (setupIntent.status !== 'succeeded') {
    logger.warn('Checkout card confirmation not completed', {
      userId,
      setupIntentId,
      setupIntentStatus: setupIntent.status,
    });
    await discardUnconfirmedCustomer(client, customerId, userId);
    throw new HttpsError('failed-precondition', CARD_NOT_CONFIRMED_MESSAGE);
  }
  const customer = await client.customers.retrieve(customerId);
  if (customer.deleted === true) return refuse('customer-deleted', setupIntentId, userId);
  const billed = idOf(customer.invoice_settings?.default_payment_method);
  if (!billed || billed !== idOf(setupIntent.payment_method)) {
    return refuse('not-default-card', setupIntentId, userId);
  }
  await assertNeverSubscribed(client, customerId, setupIntentId, userId);
  return customerId;
}

const ENDED = new Set(['canceled', 'incomplete_expired']);

/**
 * Only a customer no subscription was ever made on is subscribed. The callable's
 * unrecorded-subscription check looks customers up by the payload's email and a
 * metadata search that lags, so it can miss this one: a second call whose
 * create was ambiguous (a timeout), retried after the lock expired, would put a
 * second subscription on it. A live one is refused as unrecorded (support
 * finds it), an ended one as unusable.
 */
const assertNeverSubscribed = async (
  client: CheckoutSetupClient,
  customer: string,
  setupIntentId: string,
  userId: string,
): Promise<void> => {
  const { data } = await client.subscriptions.list({ customer, status: 'all', limit: 20 });
  if (data.length === 0) return;
  const live = data.filter((sub) => !ENDED.has(sub.status));
  if (live.length === 0) return refuse('customer-already-subscribed', setupIntentId, userId);
  logger.error('Checkout refused: the card confirmation names a customer Stripe already bills', {
    userId,
    setupIntentId,
    customerId: customer,
    subscriptionIds: live.map((sub) => sub.id),
  });
  throw new HttpsError('failed-precondition', CHECKOUT_REFUSAL_MESSAGES['unrecorded-subscription'], {
    reason: 'unrecorded-subscription',
  });
};
