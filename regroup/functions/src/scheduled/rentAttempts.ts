/**
 * Rent collection attempt records.
 *
 * One document per charge attempt in `rent-collection-attempts`, written BEFORE
 * the Stripe charge. Repeat-charge protection is derived from these records, NOT
 * from the Stripe idempotency key: Stripe forgets a key after roughly 24 hours,
 * so no key can protect across a gap longer than a day.
 *
 * The guard is IN-FLIGHT AMOUNT, not a calendar period. A guest is skipped when
 * `rentOwed - inFlightCents <= 0`, and charged the difference rather than the
 * gross balance. A calendar key cannot work here for two independent reasons:
 *
 *  - A confirmed `us_bank_account` PaymentIntent reports `processing` and
 *    settles days later, so `rentOwed` is still unreduced across a month
 *    boundary. A period key expires inside the settlement window it has to
 *    cover, and the next period re-charges money already taken.
 *  - There is no rent accrual job in regroup. `rentOwed` is raised by a human
 *    in the mobile guest form, so a calendar month buckets operator edits and
 *    correlates with nothing in the data model.
 *
 * These records are an audit trail, NOT the ledger. The ledger — the `rentOwed`
 * decrement and the `payments` document — is written only by the
 * `payment_intent.succeeded` webhook. `status` here is therefore not a
 * settlement signal.
 *
 * Document ids are Firestore auto-ids. Do NOT key these on a timestamp or any
 * other sequential value: Firestore shards by key range, so lexicographically
 * adjacent keys concentrate writes on one range instead of spreading them.
 * The creation time lives in `createdAt`, which is what ageing reads anyway.
 */

import { logger } from 'firebase-functions';
import {
  paymentsCollection,
  rentCollectionAttemptCollection,
} from '../api/firestore';
import { ReconciledAttempt, reconciledAttemptsHolding } from './rentApplied';
import { IntentLookup, StaleAttempt, staleAttemptHolds } from './staleAttempts';

export type RentAttemptStatus = 'pending' | 'awaiting_confirmation' | 'charged' | 'failed';

/**
 * Statuses whose amount is still committed and must suppress a re-charge.
 * A `charged` attempt not yet reconciled by the webhook holds its amount too;
 * chargedAttempts.ts reads those per guest.
 */
export const IN_FLIGHT_STATUSES: readonly RentAttemptStatus[] = [
  'pending',
  'awaiting_confirmation',
];

/**
 * How long an in-flight attempt holds before Stripe is asked what became of
 * it. 10 days covers ACH's 3–5 business days plus a weekend and a holiday.
 * Age alone never releases it (owner decision 2026-12-12, staleAttempts.ts):
 * only Stripe saying no money moved does; either way it is flagged
 * `needsReconciliation`, so a hold is never silent.
 */
export const STALE_IN_FLIGHT_MS = 10 * 24 * 60 * 60 * 1000;

/**
 * An attempt with no PaymentIntent id (the create threw an unknown error, or
 * the job stopped before it returned) is asked about sooner, from the next
 * daily run: a search by metadata.rentAttemptId, and when that is empty a
 * list of the charged customer's PaymentIntents (Search has no documented
 * lag bound in an outage; a list is read-after-write consistent). None found
 * by either releases it; one that can't be confirmed holds (staleAttempts.ts).
 * Round 5, I3; round 6.
 */
export const NO_INTENT_CHECK_MS = 24 * 60 * 60 * 1000;

/** Whether the scheduler asks Stripe about this unreconciled attempt now (an unreadable createdAt: yes). */
export function staleCheckDue(data: Record<string, unknown>, nowMs: number): boolean {
  const createdAt = Date.parse(typeof data.createdAt === 'string' ? data.createdAt : '');
  if (!Number.isFinite(createdAt)) return true;
  const noIntent = typeof data.paymentIntentId !== 'string' || data.paymentIntentId === '';
  return nowMs - createdAt > (noIntent ? NO_INTENT_CHECK_MS : STALE_IN_FLIGHT_MS);
}

/** Minimal shape used so a test double does not have to be a DocumentReference. */
export interface RentAttemptRef {
  id: string;
  update(data: Record<string, unknown>): Promise<unknown>;
}

/**
 * A Stripe card decline is deterministic: no money moved and the PaymentIntent
 * is left in `requires_payment_method`, so the attempt is terminal and its
 * amount must be RELEASED for tomorrow's retry. Any other error (timeout,
 * network, unknown) may have left a real charge behind, so it must stay
 * in-flight and be reconciled — releasing it would permit a double charge.
 */
export function isDeterministicDecline(err: unknown): boolean {
  const e = err as { type?: unknown; raw?: { type?: unknown } } | undefined;
  return e?.type === 'StripeCardError' || e?.raw?.type === 'card_error';
}

/** What the in-flight pass found: amounts still committed per guest. */
export interface InFlightScan {
  byGuest: Map<string, number>;
}

/**
 * The webhook's payment_intent.succeeded stamps `reconciledAt`, whatever
 * status the job wrote (its own update can land after the webhook's). A
 * stamped attempt still holds its amount until its payment has rentApplied
 * (rentApplied.ts).
 */
const isReconciled = (data: Record<string, unknown>) => data.reconciledAt != null;

/**
 * Cents already committed per guest, keyed by guestId, by pending and
 * awaiting_confirmation attempts (unreconciled `charged` ones: chargedAttempts.ts).
 *
 * Single-field `in` query on `status`, which Firestore indexes automatically —
 * unlike the balance-keyed guest selection it cannot be broken by an
 * undeployed composite index. It is also bounded by genuinely in-flight
 * charges rather than by everything that happened this month.
 */
export async function loadInFlightCentsByGuest(
  now: Date,
  lookup: IntentLookup,
): Promise<InFlightScan> {
  const snapshot = await rentCollectionAttemptCollection
    .where('status', 'in', IN_FLIGHT_STATUSES as RentAttemptStatus[])
    .get();

  const byGuest = new Map<string, number>();
  const reconciled: ReconciledAttempt[] = [];
  const stale: StaleAttempt[] = [];

  for (const doc of snapshot.docs) {
    const data = doc.data() ?? {};
    if (isReconciled(data)) {
      reconciled.push({ id: doc.id, ref: doc.ref, data });
      continue;
    }
    const guestId = data.guestId as string | undefined;
    const amountCents = data.amountCents as number | undefined;

    if (typeof guestId !== 'string' || !Number.isFinite(amountCents)) {
      logger.error('rentAttempts: malformed in-flight attempt, ignoring', {
        attemptId: doc.id,
      });
      continue;
    }

    const isStale = staleCheckDue(data, now.getTime());

    if (isStale) {
      // Stripe decides, and the attempt is flagged either way (staleAttempts.ts).
      stale.push({ id: doc.id, ref: doc.ref, data });
      continue;
    }

    byGuest.set(guestId, (byGuest.get(guestId) ?? 0) + (amountCents as number));
  }

  const held = await reconciledAttemptsHolding(reconciled, now);
  for (const { id, data } of reconciled) {
    if (!held.has(id) || typeof data.guestId !== 'string') continue;
    const amount = Number.isFinite(data.amountCents) ? (data.amountCents as number) : Infinity;
    byGuest.set(data.guestId, (byGuest.get(data.guestId) ?? 0) + amount);
  }
  await Promise.all(
    stale.map(async (attempt) => {
      if (!(await staleAttemptHolds(attempt, now, lookup))) return;
      const guestId = attempt.data.guestId as string;
      byGuest.set(guestId, (byGuest.get(guestId) ?? 0) + (attempt.data.amountCents as number));
    }),
  );

  return { byGuest };
}

/**
 * Record an attempt before charging. Returns the ref so the outcome can be
 * written back.
 *
 * Ordering is load-bearing: if this write fails no charge happens, and if the
 * charge succeeds while a follow-up write fails, this record is already durable
 * and its amount still counts as in-flight.
 */
export async function recordRentAttempt(params: {
  guestId: string;
  houseId: string;
  amountCents: number;
  nowIso: string;
  /** The customer charged: lets the stale check list their PaymentIntents. */
  stripeCustomerId?: string;
}): Promise<RentAttemptRef> {
  const { guestId, houseId, amountCents, nowIso, stripeCustomerId } = params;
  const ref = rentCollectionAttemptCollection.doc();

  await ref.create({
    guestId,
    houseId,
    amountCents,
    status: 'pending' as RentAttemptStatus,
    source: 'scheduledRentCollection',
    needsReconciliation: false,
    createdAt: nowIso,
    ...(stripeCustomerId ? { stripeCustomerId } : {}),
  });

  return ref;
}

/** Record the Stripe outcome of a recorded attempt. Never throws. */
export async function markRentAttemptCharged(
  ref: RentAttemptRef,
  intent: { id: string; status: string },
  context: { guestId: string },
): Promise<void> {
  // `succeeded` is charged, `processing` (ACH) and `requires_action` are not
  // yet. Either way the amount keeps suppressing charges until the webhook
  // lands and stamps reconciledAt (loadInFlightCentsByGuest, chargedAttempts.ts).
  const settled = intent.status === 'succeeded';

  try {
    await ref.update({
      status: (settled ? 'charged' : 'awaiting_confirmation'),
      paymentIntentId: intent.id,
      stripeStatus: intent.status,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    // The charge is real and the record is already durable and in-flight, so
    // this is recoverable — but it must be loud, not swallowed.
    logger.error('rentAttempts: charged but attempt update failed', {
      ...context,
      attemptId: ref.id,
      intentId: intent.id,
      err: (err as Error)?.message,
    });
  }
}

/**
 * Resolve a thrown charge. A decline terminates the attempt and releases its
 * amount; anything else stays in-flight pending reconciliation. Never throws.
 */
export async function markRentAttemptFailed(
  ref: RentAttemptRef,
  err: unknown,
  context: { guestId: string },
): Promise<void> {
  const declined = isDeterministicDecline(err);

  try {
    await ref.update({
      // Terminal only for a decline. Leaving an unknown outcome `pending` is
      // what stops a timeout that did charge from being charged again.
      status: (declined ? 'failed' : 'pending'),
      needsReconciliation: !declined,
      failureReason: (err as Error)?.message ?? String(err),
      updatedAt: new Date().toISOString(),
    });
  } catch (updateErr) {
    logger.error('rentAttempts: attempt failure write failed', {
      ...context,
      attemptId: ref.id,
      err: (updateErr as Error)?.message,
    });
  }
}

/**
 * Surface attempts whose Stripe outcome is unknown.
 *
 * `needsReconciliation` is set when a charge threw for a reason that is NOT a
 * deterministic decline — a timeout may have left a real PaymentIntent behind.
 * Until this existed the flag had no reader anywhere: no alert, no UI, no retry
 * job, so an unresolved charge was recorded and then never mentioned again.
 *
 * Logged at ERROR so a Cloud Logging alert can fire on it. Deliberately does
 * NOT throw: a permanently red scheduled job gets ignored, which would
 * reproduce the same silence this is meant to break, just from the other side.
 *
 * CLEARING CONTRACT: an attempt's flag is cleared ONLY by setting
 * `needsReconciliation: false`. `reconciledAt` does not clear the flag (it
 * only releases the attempt's amount: loadInFlightCentsByGuest, chargedAttempts.ts). The
 * sibling reportPaymentsNeedingReconciliation below clears the opposite way.
 *
 * Clearing the flag releases nothing. An attempt whose money moved or may
 * have moved holds (here, in chargedAttempts.ts, and in the manual-payment cap,
 * rent/inFlightCap.ts) until payments/{id}.rentApplied; only the scheduler's
 * stale check finding that no money moved releases one by age
 * (staleAttempts.ts STALE_RELEASES). While it holds, the resident can't pay
 * that amount by hand. Resolve it by getting the payment applied (resend its
 * payment_intent.succeeded event): rent-collection-alerts.md, "Resolving a
 * flagged attempt".
 *
 * DO NOT "harmonise" this query with that one by adding
 * `.where('reconciledAt', '==', null)`. Firestore's `== null` matches only an
 * existing null field, never a missing one, and no attempt carrying
 * `needsReconciliation: true` has a null `reconciledAt`: the flag's writers
 * (staleAttempts.ts, markRentAttemptFailed, rentApplied.ts) never write one,
 * and where the field exists it is the webhook's server timestamp, which is
 * not null.
 * Adding the clause would match nothing and silence this sweep permanently.
 */
export async function reportAttemptsNeedingReconciliation(): Promise<number> {
  const flagged = rentCollectionAttemptCollection.where(
    'needsReconciliation',
    '==',
    true,
  );

  // count() for the exact total, a limited select() for the sample, so payload
  // stays flat as the collection grows. An unbounded .get() here would fetch
  // every flagged doc body on every daily run.
  const total = (await flagged.count().get()).data().count;
  if (total === 0) {
    return 0;
  }

  const sample = await flagged.select('guestId', 'status').limit(20).get();

  logger.error('rentAttempts: attempts need reconciliation', {
    count: total,
    sampled: sample.size,
    // Ids and status only — never names or amounts per resident.
    attempts: sample.docs.map((doc) => ({
      attemptId: doc.id,
      guestId: (doc.data() ?? {}).guestId ?? null,
      status: (doc.data() ?? {}).status ?? null,
    })),
  });

  return total;
}

/**
 * Surfaces payments quarantined by the webhook for manual reconciliation.
 *
 * Mirrors reportAttemptsNeedingReconciliation for the `payments` collection.
 * The flag lives there rather than on an attempt record because `payments` is
 * the money record, and a resident-initiated payment has no attempt document
 * to carry a flag at all.
 *
 * Without this the flag had no reader anywhere, which is the exact failure
 * this module's own comment above describes. The reconciledAt clause is the
 * other half: an alert that cannot be cleared becomes an alert nobody reads.
 * Operators resolve a record by setting reconciledAt until a UI exists.
 *
 * CLEARING CONTRACT: `reconciledAt` is what clears a payment here. It does
 * nothing on an attempt, whose flag is cleared by setting
 * `needsReconciliation: false` (see reportAttemptsNeedingReconciliation).
 */
export async function reportPaymentsNeedingReconciliation(): Promise<number> {
  const flagged = paymentsCollection
    .where('needsManualReconciliation', '==', true)
    .where('reconciledAt', '==', null);

  const total = (await flagged.count().get()).data().count;
  if (total === 0) {
    return 0;
  }

  const sample = await flagged.select('guestId', 'refusedReason').limit(20).get();

  logger.error('rentAttempts: payments need manual reconciliation', {
    count: total,
    sampled: sample.size,
    // Ids and reasons only — never names or amounts per resident.
    payments: sample.docs.map((doc) => ({
      paymentId: doc.id,
      guestId: (doc.data() ?? {}).guestId ?? null,
      refusedReason: (doc.data() ?? {}).refusedReason ?? null,
    })),
  });

  return total;
}
