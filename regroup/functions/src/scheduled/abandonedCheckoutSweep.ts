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
 * only customers created in the last SWEEP_WINDOW_MS (30 days), one day at a
 * time from the oldest (the one about to leave the window) to the newest, each
 * day with its own page budget (PAGES_PER_DAY). Stripe search has no
 * documented order and no cursor between runs, so slicing by day is what makes
 * every customer reachable: a day with more tagged customers than its budget
 * is logged as truncated and fails the run (it would be over budget every run). A daily run sees each customer about 29 times, which
 * covers missed runs, and the work stays bounded by a month of checkouts.
 * Each customer has its own try, and each day's search too; failures are
 * counted, logged by id only, and fail the run after the rest are swept, so
 * Cloud Scheduler shows it. Every deletion is logged with its customer and
 * operator ids: it can't be undone, and Stripe keeps its event for 30 days.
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
/** Search pages read per day of the window (100 customers each). */
export const PAGES_PER_DAY = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface AbandonedSweepResult {
  checked: number;
  deleted: number;
  kept: number;
  /** Customers, or whole days' searches, that failed. */
  failed: number;
  /** Days whose page budget ran out with more results left. */
  truncatedDays: number;
}

const isCheckoutCustomer = (customer: Stripe.Customer): boolean => {
  const meta = customer.metadata ?? {};
  return meta.purpose === CHECKOUT_SETUP_PURPOSE && typeof meta.userId === 'string' && meta.userId !== '';
};

/** Handles one search result; counts it in `result`. Never throws. */
async function sweepCustomer(
  client: AbandonedCheckoutClient,
  customer: Stripe.Customer,
  cutoffS: number,
  result: AbandonedSweepResult,
): Promise<void> {
  result.checked += 1;
  // Re-checked here: the search is only a filter, the metadata is the proof.
  if (!isCheckoutCustomer(customer) || customer.created >= cutoffS) {
    result.kept += 1;
    return;
  }
  try {
    if (await deleteIfNeverSubscribed(client, customer.id)) {
      result.deleted += 1;
      logger.info('abandoned_checkout_sweep.deleted', {
        customerId: customer.id,
        userId: customer.metadata.userId,
      });
    } else {
      result.kept += 1;
    }
  } catch (error) {
    result.failed += 1;
    logger.error('abandoned_checkout_sweep.delete_failed', {
      customerId: customer.id,
      ...stripeErrorLogFields(error),
    });
  }
}

/** One day's slice of the window, paged up to PAGES_PER_DAY. Throws on a failed search. */
async function sweepDay(
  client: AbandonedCheckoutClient,
  fromS: number,
  toS: number,
  cutoffS: number,
  result: AbandonedSweepResult,
): Promise<void> {
  let next: string | undefined;
  for (let page = 0; page < PAGES_PER_DAY; page += 1) {
    const res = await client.customers.search({
      query: `metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}' AND created>=${fromS} AND created<${toS}`,
      limit: 100,
      ...(next ? { page: next } : {}),
    });
    for (const customer of res.data) await sweepCustomer(client, customer, cutoffS, result);
    if (!res.has_more || !res.next_page) return;
    next = res.next_page;
  }
  result.truncatedDays += 1;
  logger.warn('abandoned_checkout_sweep.day_truncated', { fromS, toS });
}

/**
 * One sweep over the window, a day at a time, oldest first. Never throws: a
 * failed customer or day is counted in `failed` and the rest still run.
 */
export async function sweepAbandonedCheckoutCustomers(
  client: AbandonedCheckoutClient,
  now: number = Date.now(),
): Promise<AbandonedSweepResult> {
  const cutoffS = Math.floor((now - ABANDONED_MIN_AGE_MS) / 1000);
  const windowStartS = Math.floor((now - SWEEP_WINDOW_MS) / 1000);
  const dayS = DAY_MS / 1000;
  const result: AbandonedSweepResult = { checked: 0, deleted: 0, kept: 0, failed: 0, truncatedDays: 0 };
  for (let fromS = windowStartS; fromS < cutoffS; fromS += dayS) {
    const toS = Math.min(fromS + dayS, cutoffS);
    try {
      await sweepDay(client, fromS, toS, cutoffS, result);
    } catch (error) {
      result.failed += 1;
      logger.error('abandoned_checkout_sweep.search_failed', { fromS, toS, ...stripeErrorLogFields(error) });
    }
  }
  return result;
}

export const abandonedCheckoutSweep = onSchedule(
  { schedule: '30 4 * * *', timeZone: 'UTC', timeoutSeconds: 540, secrets: [STRIPE_SECRET_KEY] },
  async () => {
    const result = await sweepAbandonedCheckoutCustomers(stripe);
    logger.info('abandoned_checkout_sweep.done', { ...result });
    // Every other customer was still swept; failing the run makes it visible.
    if (result.failed > 0) throw new Error(`abandoned_checkout_sweep.failed: ${result.failed}`);
    // A day over its page budget is over it on every run (each run's slices
    // move by whole days), so its extra customers would never be reached.
    if (result.truncatedDays > 0) {
      throw new Error(`abandoned_checkout_sweep.truncated: ${result.truncatedDays} day(s)`);
    }
  },
);
