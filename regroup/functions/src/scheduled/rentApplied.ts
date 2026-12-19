/**
 * A reconciled rent attempt holds its amount until its payment has lowered
 * rentOwed.
 *
 * The payment_intent.succeeded webhook upserts payments/{paymentIntentId}
 * (step 1), stamps the attempt's reconciledAt (step 1b), and only then runs
 * the transaction that lowers rentOwed and sets rentApplied (step 2). If that
 * transaction fails, Stripe redelivers later (up to 3 days in live mode). A
 * run in between would see a reconciled attempt, hold nothing, and charge the
 * still-unreduced balance again. So reconciledAt alone releases nothing.
 *
 * Rule, per reconciled attempt (the scheduler never writes rentOwed):
 * - reconciled before RENT_APPLIED_SINCE (2026-10-07, #74, when the webhook
 *   began writing rentApplied): legacy, released. Its payment can't carry
 *   the field, and it predates the race.
 * - payments/{paymentIntentId} has rentApplied === true, or a numeric
 *   rentAppliedAmountCents (written in the same transaction): released.
 * - doc exists without either, doc missing, no paymentIntentId, a read error,
 *   or an unreadable reconciledAt: held. Step 1 writes the doc before the
 *   stamp, so a missing one is not a state the webhook leaves.
 * - held past WEBHOOK_RETRY_MS: flagged (needsReconciliation, rentNotApplied)
 *   and held until applied, re-flagged on any run that finds the flag
 *   cleared (a webhook redelivery rewrites needsReconciliation: false). A
 *   read error is held but not flagged.
 *
 * Bounded reads: once a run sees the payment applied it stamps the attempt's
 * appliedVerifiedAt, and later runs release it without reading. So each
 * payment is read until it is first seen applied, never again after; there
 * is no age-based release.
 */
import { logger } from 'firebase-functions';
import { paymentsCollection } from '../api/firestore';
import type { RentAttemptRef } from './rentAttempts';

const DAY_MS = 24 * 60 * 60 * 1000;
export const RENT_APPLIED_SINCE_MS = Date.parse('2026-10-07T00:00:00.000Z');
/** Stripe retries a failed live webhook delivery for up to 3 days. */
export const WEBHOOK_RETRY_MS = 3 * DAY_MS;

export interface ReconciledAttempt {
  id: string;
  ref: RentAttemptRef;
  data: Record<string, unknown>;
}

/** reconciledAt as epoch ms (Firestore Timestamp, Date, ISO string), or null. */
export function millis(value: unknown): number | null {
  if (typeof value === 'string') return Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
  if (value instanceof Date) return value.getTime();
  const toMillis = (value as { toMillis?: unknown } | null)?.toMillis;
  return typeof toMillis === 'function' ? (toMillis.call(value) as number) : null;
}

export type Applied = 'yes' | 'no' | 'unknown';

/**
 * The applied witness on a payments doc: rentApplied, or a numeric
 * rentAppliedAmountCents (both written in the decrement's transaction).
 * Shared with the manual-payment cap (rent/inFlightCap.ts).
 */
export const isPaymentApplied = (snap: { get(field: string): unknown }): boolean =>
  snap.get('rentApplied') === true || typeof snap.get('rentAppliedAmountCents') === 'number';

/** Whether payments/{paymentIntentId} has lowered rentOwed. Never throws. */
export async function paymentApplied(paymentIntentId: unknown, attemptId: string): Promise<Applied> {
  if (typeof paymentIntentId !== 'string' || paymentIntentId === '') return 'no';
  try {
    const snap = await paymentsCollection.doc(paymentIntentId).get();
    if (!snap.exists) return 'no';
    return isPaymentApplied(snap) ? 'yes' : 'no';
  } catch (err) {
    logger.error('rentApplied: payment read failed, holding the attempt', {
      attemptId,
      err: (err as Error)?.message,
    });
    return 'unknown';
  }
}

async function mark(attempt: ReconciledAttempt, fields: Record<string, unknown>): Promise<void> {
  try {
    await attempt.ref.update(fields);
  } catch (err) {
    logger.error('rentApplied: could not update attempt', { attemptId: attempt.id, err: (err as Error)?.message });
  }
}

/**
 * A reconciled attempt released without reading its payment: legacy (before
 * RENT_APPLIED_SINCE), or already seen applied (appliedVerifiedAt). Shared
 * with the manual-payment cap (rent/inFlightCap.ts).
 */
export function releasedWithoutRead(data: Record<string, unknown>): boolean {
  const at = millis(data.reconciledAt);
  return (at !== null && at < RENT_APPLIED_SINCE_MS) || data.appliedVerifiedAt != null;
}

/** Whether one reconciled attempt still holds its amount. Never throws. */
async function holds(attempt: ReconciledAttempt, now: Date): Promise<boolean> {
  const { data } = attempt;
  const at = millis(data.reconciledAt);
  if (releasedWithoutRead(data)) return false;

  const applied = await paymentApplied(data.paymentIntentId, attempt.id);
  if (applied === 'yes') {
    await mark(attempt, { appliedVerifiedAt: now.toISOString(), rentNotApplied: false });
    return false;
  }
  const pastRetry = at === null || now.getTime() - at > WEBHOOK_RETRY_MS;
  if (applied === 'no' && pastRetry && data.needsReconciliation !== true) {
    logger.error('rentApplied: reconciled payment never lowered rentOwed, holding', {
      attemptId: attempt.id,
      guestId: data.guestId ?? null,
    });
    await mark(attempt, { needsReconciliation: true, rentNotApplied: true });
  }
  return true;
}

/** Ids of the given reconciled attempts that still hold their amount. */
export async function reconciledAttemptsHolding(
  attempts: readonly ReconciledAttempt[],
  now: Date,
): Promise<Set<string>> {
  const verdicts = await Promise.all(attempts.map(async (a) => [a.id, await holds(a, now)] as const));
  return new Set(verdicts.filter(([, held]) => held).map(([id]) => id));
}
