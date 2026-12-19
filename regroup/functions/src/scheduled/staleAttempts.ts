/**
 * What a stale in-flight rent attempt still holds (owner decisions
 * 2026-12-08 and 2026-12-12): an attempt is never released by age alone.
 * Once older than STALE_IN_FLIGHT_MS, Stripe is asked what became of its
 * PaymentIntent, by the attempt's `paymentIntentId` or, when the job never
 * learned it (a crash, or an error before the create returned), by searching
 * for the attempt id the create call sets as `metadata.rentAttemptId`:
 *   canceled, requires_payment_method, or no PaymentIntent (no money moved) -> release
 *   succeeded, processing, any other status, or no answer                   -> keep holding
 * Either way the attempt is flagged `needsReconciliation` for a human. The
 * scheduler never writes `rentOwed`. Used for `charged` attempts
 * (chargedAttempts.ts) and pending / awaiting_confirmation (rentAttempts.ts).
 */
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import type { RentAttemptRef } from './rentAttempts';
import { paymentApplied } from './rentApplied';

export interface IntentLookup {
  retrieve(id: string): Promise<{ status: string }>;
  /** PaymentIntents whose metadata.rentAttemptId is this attempt id. */
  findByAttemptId(attemptId: string): Promise<Array<{ id: string; status: string }>>;
  /** The customer's PaymentIntents created since then (a list: read-after-write consistent). */
  listForCustomer(
    customer: string,
    createdGteSec: number,
  ): Promise<{
    data: Array<{ id: string; status: string; metadata?: Record<string, string> }>;
    has_more: boolean;
  }>;
}

/**
 * Stripe's Search API is eventually consistent: usually current within a
 * minute, but Stripe documents no bound during an outage. So an empty search
 * is confirmed with a list (askStripe) before `no_payment_intent` is cached.
 */
export const stripeIntentLookup = (stripe: Stripe): IntentLookup => ({
  retrieve: (id) => stripe.paymentIntents.retrieve(id),
  findByAttemptId: async (attemptId) =>
    (
      await stripe.paymentIntents.search({
        query: `metadata["rentAttemptId"]:"${attemptId}"`,
        limit: 10,
      })
    ).data,
  // Platform account, as the autopay create (no stripeAccount option).
  listForCustomer: async (customer, gte) => {
    const page = await stripe.paymentIntents.list({ customer, created: { gte }, limit: 100 });
    return { data: page.data, has_more: page.has_more };
  },
});

/** Listed before the attempt was recorded, for clock skew. */
const LIST_MARGIN_MS = 10 * 60 * 1000;

/**
 * An empty search confirmed by a list of the charged customer's recent
 * PaymentIntents (round 6): the PaymentIntents for this attempt, possibly
 * none. Null when it can't be confirmed (no customer recorded, an unreadable
 * createdAt, more than one page): the attempt then holds, uncached.
 */
async function listedForAttempt(
  attempt: StaleAttempt,
  lookup: IntentLookup,
): Promise<Array<{ id: string; status: string }> | null> {
  const customer = attempt.data.stripeCustomerId;
  const createdAt = Date.parse(
    typeof attempt.data.createdAt === 'string' ? attempt.data.createdAt : '',
  );
  if (typeof customer !== 'string' || customer === '' || !Number.isFinite(createdAt)) return null;
  const page = await lookup.listForCustomer(
    customer,
    Math.floor((createdAt - LIST_MARGIN_MS) / 1000),
  );
  const mine = page.data.filter((pi) => pi.metadata?.rentAttemptId === attempt.id);
  return mine.length === 0 && page.has_more ? null : mine;
}

/** Stripe has no PaymentIntent for the attempt: the create never took effect. */
const NO_INTENT = 'no_payment_intent';
/**
 * Succeeded, and payments/{id}.rentApplied: the webhook lowered rentOwed even
 * though its attempt stamp didn't land, so the attempt holds nothing.
 */
const APPLIED = 'succeeded_and_applied';
/** No money moved, or it was taken and applied: the attempt is released. */
/** Stripe answers meaning no money moved, or it was applied: the only releases (shared with rent/inFlightCap.ts). */
export const STALE_RELEASES: ReadonlySet<string> = new Set([
  'canceled',
  'requires_payment_method',
  NO_INTENT,
  APPLIED,
]);
const RELEASES = STALE_RELEASES;
/** Answers that never change again, so Stripe is not asked twice. */
const CACHED = new Set([...RELEASES, 'succeeded']);
/** Firestore auto ids; anything else is not put into a search query. */
const SAFE_ATTEMPT_ID = /^[A-Za-z0-9_-]{1,128}$/;

export interface StaleAttempt {
  id: string;
  ref: RentAttemptRef;
  data: Record<string, unknown>;
}

interface Answer {
  status: string;
  /** The PaymentIntent the answer is about, when there is one. */
  intentId?: string;
}

const previous = (data: Record<string, unknown>): Partial<Answer> =>
  (data.staleCheck as Partial<Answer> | undefined) ?? {};

/** Stripe's answer for the attempt. Null when unknown. */
async function askStripe(attempt: StaleAttempt, lookup: IntentLookup): Promise<Answer | null> {
  const intentId = attempt.data.paymentIntentId;
  try {
    if (typeof intentId === 'string' && intentId !== '') {
      return { status: (await lookup.retrieve(intentId)).status, intentId };
    }
    if (!SAFE_ATTEMPT_ID.test(attempt.id)) return null;
    let found = await lookup.findByAttemptId(attempt.id);
    if (found.length === 0) {
      const listed = await listedForAttempt(attempt, lookup);
      if (listed === null) return null; // can't confirm: hold, ask again next run
      if (listed.length === 0) return { status: NO_INTENT };
      found = listed;
    }
    // Any PaymentIntent that may have moved money decides.
    const pi = found.find((p) => !RELEASES.has(p.status)) ?? found[0];
    return { status: pi.status, intentId: pi.id };
  } catch (err) {
    logger.error('staleAttempts: could not ask Stripe, still holding', {
      attemptId: attempt.id,
      err: (err as Error)?.message,
    });
    return null;
  }
}

/**
 * Stripe's answer, remembered when final, else asked. A succeeded payment
 * whose payments doc has rentApplied becomes APPLIED; that is re-checked on
 * every run while it holds, since the webhook's decrement may land later.
 */
async function intentStatus(attempt: StaleAttempt, lookup: IntentLookup): Promise<Answer | null> {
  const known = previous(attempt.data);
  const answer =
    typeof known.status === 'string' && CACHED.has(known.status)
      ? {
          status: known.status,
          intentId:
            known.intentId ??
            (typeof attempt.data.paymentIntentId === 'string'
              ? attempt.data.paymentIntentId
              : undefined),
        }
      : await askStripe(attempt, lookup);
  if (answer?.status !== 'succeeded' || !answer.intentId) return answer;
  const applied = await paymentApplied(answer.intentId, attempt.id);
  return applied === 'yes' ? { ...answer, status: APPLIED } : answer;
}

/** Whether a stale attempt still holds its amount; flags it. Never throws. */
export async function staleAttemptHolds(
  attempt: StaleAttempt,
  now: Date,
  lookup: IntentLookup,
): Promise<boolean> {
  const { data } = attempt;
  const answer = await intentStatus(attempt, lookup);
  const status = answer?.status ?? null;
  const holds = status === null || !RELEASES.has(status);
  const changed = status !== null && status !== previous(data).status;
  // A hold is (re-)flagged whenever the flag is found cleared; a release only
  // when first decided, so a human can clear it. The daily sweep reports flags.
  if (!(changed || (holds && data.needsReconciliation !== true))) return holds;
  logger.error(
    holds
      ? 'staleAttempts: stale attempt, still holding'
      : 'staleAttempts: stale attempt moved no money or was applied, releasing',
    {
      attemptId: attempt.id,
      guestId: data.guestId ?? null,
      stripeStatus: status,
    },
  );
  try {
    await attempt.ref.update({
      needsReconciliation: true,
      ...(answer !== null
        ? { staleCheck: { ...answer, intentId: answer.intentId ?? null, at: now.toISOString() } }
        : {}),
      ...(!holds && data.staleReleasedAt == null ? { staleReleasedAt: now.toISOString() } : {}),
    });
  } catch (err) {
    logger.error('staleAttempts: could not flag the attempt', {
      attemptId: attempt.id,
      err: (err as Error)?.message,
    });
  }
  return holds;
}
