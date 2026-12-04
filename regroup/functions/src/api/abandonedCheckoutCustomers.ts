import { logger } from 'firebase-functions';
import Stripe from 'stripe';
import { STRIPE_API_VERSION } from '../util/stripeApiVersion';
import { CHECKOUT_SETUP_PURPOSE } from './cardValidation';
import { isResourceMissing } from '../util/stripe';
import { stripeErrorLogFields } from '../util/stripeErrorLog';

/**
 * Customers an abandoned 3-D Secure step left. Checkout keeps the customer of a
 * card whose bank asks for authentication, for the browser's step; an operator
 * who never finishes it (or whose second call is refused) leaves a customer
 * holding their email and card with no subscription. Every checkout customer
 * carries `metadata: { userId, purpose: "regroup_checkout" }` (api/stripe.ts),
 * the server-set ownership proof account deletion relies on, so these are found
 * and deleted. Only a customer no subscription was ever made on is deleted:
 * deleting a customer cancels its subscriptions.
 */

export type AbandonedCheckoutClient = Pick<Stripe, 'customers' | 'subscriptions'>;

export type SweepOptions = {
  /**
   * Also list the customers with this email (as given, and lowercased when that
   * differs). The list is consistent, unlike the metadata search (which lags
   * about a minute), but exact and case-sensitive: a customer made with another
   * email is found only by the search.
   */
  email?: string;
  /** Only customers created before this time (epoch ms). */
  createdBefore?: number;
  /** Never this customer (the one the checkout just subscribed). */
  keep?: string;
  /**
   * Throw when a customer could not be listed, checked or deleted (account
   * deletion, whose step then fails and resumes). Otherwise best effort: logged,
   * never thrown.
   */
  strict?: boolean;
};

/** Pages read per lookup; each holds up to 100 customers. */
const MAX_PAGES = 10;

const tagged = (customer: Stripe.Customer, uid: string): boolean =>
  customer.metadata?.userId === uid && customer.metadata?.purpose === CHECKOUT_SETUP_PURPOSE;

class IncompleteLookupError extends Error {}

const listByEmail = async (client: AbandonedCheckoutClient, email: string): Promise<Stripe.Customer[]> => {
  const found: Stripe.Customer[] = [];
  let startingAfter: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await client.customers.list({
      email,
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    found.push(...res.data);
    if (!res.has_more || res.data.length === 0) return found;
    startingAfter = res.data[res.data.length - 1].id;
  }
  throw new IncompleteLookupError('More customers with this email than the sweep reads');
};

const searchByMetadata = async (client: AbandonedCheckoutClient, uid: string): Promise<Stripe.Customer[]> => {
  const found: Stripe.Customer[] = [];
  let next: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await client.customers.search({
      query: `metadata['userId']:'${uid}' AND metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}'`,
      limit: 100,
      ...(next ? { page: next } : {}),
    });
    found.push(...res.data);
    if (!res.has_more || !res.next_page) return found;
    next = res.next_page;
  }
  throw new IncompleteLookupError('More tagged customers than the sweep reads');
};

const candidates = async (
  client: AbandonedCheckoutClient,
  uid: string,
  options: SweepOptions,
): Promise<Stripe.Customer[]> => {
  const byId = new Map<string, Stripe.Customer>();
  const emails = options.email ? [...new Set([options.email, options.email.toLowerCase()])] : [];
  const lists = await Promise.all([
    ...emails.map((email) => listByEmail(client, email)),
    // The uid goes into the search query, quoted: a quote or a backslash could
    // change what it matches. Firebase uids use only these characters; any
    // other uid is found by the email list only.
    /^[A-Za-z0-9_-]+$/.test(uid) ? searchByMetadata(client, uid) : Promise.resolve([]),
  ]);
  for (const customer of lists.flat()) byId.set(customer.id, customer);
  const cutoffS = options.createdBefore !== undefined ? options.createdBefore / 1000 : Infinity;
  return [...byId.values()].filter(
    (c) => tagged(c, uid) && c.id !== options.keep && c.created < cutoffS,
  );
};

/** Deletes the customer unless a subscription was ever made on it; true if deleted. */
export const deleteIfNeverSubscribed = async (client: AbandonedCheckoutClient, customerId: string): Promise<boolean> => {
  const subs = await client.subscriptions.list({ customer: customerId, status: 'all', limit: 1 });
  if (subs.data.length > 0) return false;
  try {
    await client.customers.del(customerId);
  } catch (error) {
    // Already gone (a resumed deletion, or two sweeps at once): the goal holds.
    if (!isResourceMissing(error)) throw error;
  }
  return true;
};

/**
 * Deletes this operator's checkout customers that never had a subscription and
 * returns how many. One failure doesn't stop the rest. Logs ids and counts
 * only. With `strict`, throws after trying them all if any failed (or could not
 * be listed); otherwise never throws.
 */
export async function discardAbandonedCheckoutCustomers(
  client: AbandonedCheckoutClient,
  uid: string,
  options: SweepOptions = {},
): Promise<number> {
  let found: Stripe.Customer[];
  try {
    found = await candidates(client, uid, options);
  } catch (error) {
    logger.error('Abandoned checkout customers not listed; any found later still hold no subscription', {
      userId: uid,
      ...stripeErrorLogFields(error),
    });
    if (options.strict) throw error;
    return 0;
  }
  let deleted = 0;
  const failed: string[] = [];
  for (const customer of found) {
    try {
      if (await deleteIfNeverSubscribed(client, customer.id)) deleted += 1;
    } catch (error) {
      failed.push(customer.id);
      logger.error('Abandoned checkout customer not deleted; it holds no subscription', {
        userId: uid,
        customerId: customer.id,
        ...stripeErrorLogFields(error),
      });
    }
  }
  if (deleted > 0) logger.info('Deleted abandoned checkout customers', { userId: uid, deleted });
  if (options.strict && failed.length > 0) {
    throw new Error(`Abandoned checkout customers not deleted: ${failed.join(', ')}`);
  }
  return deleted;
}

/** The whole post-checkout sweep's budget, and each Stripe call's. */
export const AFTER_CHECKOUT_SWEEP_CAP_MS = 10_000;
const QUICK_CALL_TIMEOUT_MS = 8000;

/**
 * The sweep after a checkout succeeded, best effort, on a short client with no
 * retries, and given up (not awaited further) after AFTER_CHECKOUT_SWEEP_CAP_MS:
 * the callable awaits it before answering, and a slow Stripe must not push a
 * checkout that already succeeded past its 60 s timeout (the web would then
 * delete the new account). A customer it misses is deleted by the next
 * checkout or by account deletion.
 */
export async function discardCheckoutCustomersQuickly(
  uid: string,
  options: SweepOptions,
  client?: AbandonedCheckoutClient,
): Promise<number> {
  const stripe: AbandonedCheckoutClient =
    client ??
    new Stripe(process.env.STRIPE_SECRET_KEY!, {
      apiVersion: STRIPE_API_VERSION,
      timeout: QUICK_CALL_TIMEOUT_MS,
      maxNetworkRetries: 0,
    });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<number>((resolve) => {
    timer = setTimeout(() => {
      logger.warn('Abandoned checkout customer sweep gave up after its time cap', { userId: uid });
      resolve(0);
    }, AFTER_CHECKOUT_SWEEP_CAP_MS);
  });
  try {
    return await Promise.race([discardAbandonedCheckoutCustomers(stripe, uid, { ...options, strict: false }), cap]);
  } finally {
    clearTimeout(timer);
  }
}
