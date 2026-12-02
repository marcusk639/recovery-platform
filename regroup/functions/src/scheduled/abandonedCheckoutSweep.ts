/**
 * abandonedCheckoutSweep: deletes, once a day, the Stripe customers abandoned
 * 3-D Secure steps left (owner decision on #352, "Yes, before launch").
 *
 * Checkout keeps the customer of a card whose bank asks for authentication, for
 * the browser's step. If the operator never finishes it and then never checks
 * out again or deletes their account, nothing else deletes that customer, which
 * holds their email and card (api/abandonedCheckoutCustomers.ts covers the other
 * routes). A customer qualifies only if:
 * - it is a checkout customer: `metadata.purpose` is CHECKOUT_SETUP_PURPOSE and
 *   it names an operator (`metadata.userId`), both set by the server
 *   (api/stripe.ts). Ownership is the metadata, so the search is by the
 *   purpose tag, not by uid;
 * - it is over 24 h old, well past the hour a second checkout call may still
 *   use its SetupIntent;
 * - no subscription of any status was ever made on it (deleting a customer
 *   cancels its subscriptions; a canceled one is a real operator's history).
 *
 * Every checkout customer is tagged, paying ones included, so the search reads
 * only customers created in the last SWEEP_WINDOW_MS (30 days): a daily run
 * sees each customer about 29 times, which covers missed runs, and the work
 * stays bounded by a month of checkouts instead of growing forever. Pages are
 * capped (MAX_PAGES); a truncated run is logged and the next run continues.
 * Each customer has its own try; failures are counted, logged by id only, and
 * fail the run after the rest are swept, so Cloud Scheduler shows it.
 */
import { logger } from 'firebase-functions';
import type Stripe from 'stripe';
import { onSchedule } from '../util/sentry/scheduler';
import { STRIPE_SECRET_KEY } from '../config';
import { stripe } from '../api/stripe';
import { CHECKOUT_SETUP_PURPOSE } from '../api/cardValidation';
import {
  deleteIfNeverSubscribed,
  type AbandonedCheckoutClient,
} from '../api/abandonedCheckoutCustomers';
import { stripeErrorLogFields } from '../util/stripeErrorLog';

/** A customer younger than this is left alone. */
export const ABANDONED_MIN_AGE_MS = 24 * 60 * 60 * 1000;
/** Only customers created within this window are read. */
export const SWEEP_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Search pages read per run (100 customers each). */
const MAX_PAGES = 10;

export interface AbandonedSweepResult {
  checked: number;
  deleted: number;
  kept: number;
  failed: number;
  /** The page cap was reached with more results left; the next run continues. */
  truncated: boolean;
}

const isCheckoutCustomer = (customer: Stripe.Customer): boolean => {
  const meta = customer.metadata ?? {};
  return meta.purpose === CHECKOUT_SETUP_PURPOSE && typeof meta.userId === 'string' && meta.userId !== '';
};

/** One sweep; never throws for one customer, only for a failed search. */
export async function sweepAbandonedCheckoutCustomers(
  client: AbandonedCheckoutClient,
  now: number = Date.now(),
): Promise<AbandonedSweepResult> {
  const cutoffS = Math.floor((now - ABANDONED_MIN_AGE_MS) / 1000);
  const fromS = Math.floor((now - SWEEP_WINDOW_MS) / 1000);
  const result: AbandonedSweepResult = { checked: 0, deleted: 0, kept: 0, failed: 0, truncated: false };
  let next: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await client.customers.search({
      query: `metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}' AND created>${fromS} AND created<${cutoffS}`,
      limit: 100,
      ...(next ? { page: next } : {}),
    });
    for (const customer of res.data) {
      result.checked += 1;
      // Re-checked here: the search is only a filter, the metadata is the proof.
      if (!isCheckoutCustomer(customer) || customer.created >= cutoffS) {
        result.kept += 1;
        continue;
      }
      try {
        if (await deleteIfNeverSubscribed(client, customer.id)) result.deleted += 1;
        else result.kept += 1;
      } catch (error) {
        result.failed += 1;
        logger.error('abandoned_checkout_sweep.delete_failed', {
          customerId: customer.id,
          ...stripeErrorLogFields(error),
        });
      }
    }
    if (!res.has_more || !res.next_page) return result;
    next = res.next_page;
  }
  result.truncated = true;
  return result;
}

export const abandonedCheckoutSweep = onSchedule(
  { schedule: '30 4 * * *', timeZone: 'UTC', timeoutSeconds: 540, secrets: [STRIPE_SECRET_KEY] },
  async () => {
    const result = await sweepAbandonedCheckoutCustomers(stripe);
    logger.info('abandoned_checkout_sweep.done', { ...result });
    if (result.truncated) logger.warn('abandoned_checkout_sweep.truncated', { ...result });
    // Every other customer was still swept; failing the run makes it visible.
    if (result.failed > 0) throw new Error(`abandoned_checkout_sweep.failed: ${result.failed}`);
  },
);
