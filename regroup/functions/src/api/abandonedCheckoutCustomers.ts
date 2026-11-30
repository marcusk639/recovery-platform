import { logger } from 'firebase-functions';
import type Stripe from 'stripe';
import { CHECKOUT_SETUP_PURPOSE } from './cardValidation';
import { SETUP_AUTHENTICATION_WINDOW_MS } from './checkoutCardSetup';

/**
 * Customers an abandoned 3-D Secure step left (S4). Checkout keeps the customer
 * of a card whose bank asks for authentication, for the browser's step; an
 * operator who never finishes it leaves a customer holding their email and card
 * with no subscription. Every checkout customer carries
 * `metadata: { userId, purpose: "regroup_checkout" }` (api/stripe.ts), the
 * server-set ownership proof account deletion relies on, so these are found and
 * deleted. Only a customer no subscription was ever made on is deleted: deleting
 * a customer cancels its subscriptions.
 */

export type AbandonedCheckoutClient = Pick<Stripe, 'customers' | 'subscriptions'>;

export type SweepOptions =
  | {
      /**
       * Checkout's sweep, before it creates a customer, under its lock: the
       * customers with this email (a consistent list), only those older than
       * the window in which a second call may still use their SetupIntent, so
       * a step still under way in another tab is left alone.
       */
      email: string;
      now?: number;
    }
  | {
      /** Account deletion's sweep: every one Stripe's search finds, any age. */
      email?: undefined;
    };

const tagged = (customer: Stripe.Customer, uid: string): boolean =>
  customer.metadata?.userId === uid && customer.metadata?.purpose === CHECKOUT_SETUP_PURPOSE;

const candidates = async (
  client: AbandonedCheckoutClient,
  uid: string,
  options: SweepOptions,
): Promise<Stripe.Customer[]> => {
  if (options.email !== undefined) {
    const cutoffS = ((options.now ?? Date.now()) - SETUP_AUTHENTICATION_WINDOW_MS) / 1000;
    const { data } = await client.customers.list({ email: options.email, limit: 20 });
    return data.filter((c) => tagged(c, uid) && c.created < cutoffS);
  }
  // The search can lag a minute behind a customer just made.
  const { data } = await client.customers.search({
    query: `metadata['userId']:'${uid}' AND metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}'`,
    limit: 20,
  });
  return data.filter((c) => tagged(c, uid));
};

/**
 * Deletes this operator's checkout customers that never had a subscription and
 * returns how many. Best effort: never throws, logs ids and counts only.
 */
export async function discardAbandonedCheckoutCustomers(
  client: AbandonedCheckoutClient,
  uid: string,
  options: SweepOptions = {},
): Promise<number> {
  if (!/^[A-Za-z0-9_-]+$/.test(uid)) return 0;
  let deleted = 0;
  try {
    for (const customer of await candidates(client, uid, options)) {
      const subs = await client.subscriptions.list({ customer: customer.id, status: 'all', limit: 1 });
      if (subs.data.length > 0) continue;
      await client.customers.del(customer.id);
      deleted += 1;
    }
    if (deleted > 0) logger.info('Deleted abandoned checkout customers', { userId: uid, deleted });
  } catch (error) {
    logger.error('Abandoned checkout customers not swept; they hold no subscription', {
      userId: uid,
      deleted,
      stripeErrorType: (error as { type?: unknown })?.type,
    });
  }
  return deleted;
}
