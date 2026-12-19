/**
 * The manual-payment cap, reduced by the guest's own autopay money in flight
 * (owner decision 2026-12-15, item 6: the reverse direction of F4).
 *
 * An autopay charge lowers rentOwed only when the payment_intent.succeeded
 * webhook applies it, which for ACH is about 4 business days after the charge.
 * Until then `createPaymentIntent` would let the resident, or a manager paying
 * for them, pay the same balance again, leaving a credit nobody asked for. So
 * the most that can be paid by hand is `owedCents - inFlightAutopayCents`.
 *
 * Records only: Firestore reads, never a Stripe call, from a resident-facing
 * callable. One per-guest query (`guestId ==`, a single-field index Firestore
 * keeps automatically, so no composite index), filtered in memory as
 * scheduled/chargedAttempts.ts does, one payments read per counted attempt
 * with a PaymentIntent id, and the guest doc again.
 *
 * What counts: `pending`, `awaiting_confirmation` and `charged` attempts,
 * reconciled or not, until payments/{id} shows them applied (the scheduler's
 * isPaymentApplied, rentApplied.ts) or failed (the webhook's
 * handlePaymentIntentFailed writes status "failed", e.g. a returned ACH debit,
 * and never over a paid doc). The scheduler has the same blind spot for a
 * failed payment, unchanged here: its attempt stays in flight and autopay
 * doesn't retry until the 10-day stale check asks Stripe.
 *
 * Age alone releases nothing (round 4, B: an earlier choice released on any
 * escalation, which let a resident pay twice for a card charge that had
 * succeeded but was never applied). Past STALE_IN_FLIGHT_MS an unreconciled
 * attempt is released only when the scheduler's stale check found that no
 * money moved (STALE_RELEASES). Anything that moved or may have moved money,
 * and every reconciled attempt, counts until payments/{id}.rentApplied. A
 * human resolves such an attempt by getting the payment applied (resend its
 * payment_intent.succeeded event; rent-collection-alerts.md), never by
 * clearing flags; until then the resident can't pay that amount by hand.
 *
 * Fail safe: a failed read refuses (`unavailable`), never pays uncapped. A
 * malformed amount on a counted attempt is Infinity and refuses the payment.
 * That is stricter than the scheduler, which charges past a malformed
 * pending/awaiting attempt (it ignores it) and blocks only on a malformed
 * `charged` or reconciled one.
 *
 * Not counted (known limit): the resident's own other open
 * resident-payment-records. Without asking Stripe a processing ACH payment
 * can't be told from an abandoned payment sheet, and counting abandoned ones
 * would lock a resident out for days after closing a sheet.
 */
import { logger } from 'firebase-functions';
import { HttpsError } from '../util/sentry/https';
import {
  guestCollection,
  paymentsCollection,
  rentCollectionAttemptCollection,
} from '../api/firestore';
import { IN_FLIGHT_STATUSES, staleCheckDue } from '../scheduled/rentAttempts';
import { STALE_RELEASES } from '../scheduled/staleAttempts';
import { isPaymentApplied, releasedWithoutRead } from '../scheduled/rentApplied';

const COUNTED_STATUSES: readonly unknown[] = [...IN_FLIGHT_STATUSES, 'charged'];

/** What payments/{id} says about an autopay charge. Throws on a failed read. */
async function paymentState(paymentIntentId: string): Promise<'applied' | 'failed' | 'open'> {
  const snap = await paymentsCollection.doc(paymentIntentId).get();
  if (!snap.exists) return 'open';
  if (isPaymentApplied(snap)) return 'applied';
  return snap.get('status') === 'failed' ? 'failed' : 'open';
}

/**
 * Released by age only once the scheduler's stale check found that NO money
 * moved (round 4, B): Stripe said `canceled` or `requires_payment_method`,
 * found no PaymentIntent, or the payment is applied (STALE_RELEASES, the set
 * the scheduler releases on). Any answer that moved or may have moved money
 * (`succeeded`, `processing`, `requires_action`, `requires_capture`, unknown)
 * keeps counting until payments/{id}.rentApplied, as does every reconciled
 * attempt (Stripe said succeeded). Never on needsReconciliation, which a
 * human clears and markRentAttemptFailed sets at charge time.
 */
function noMoneyMoved(data: Record<string, unknown>, now: number): boolean {
  if (data.reconciledAt != null) return false;
  // Only once the check was due: 10 days, or 24h with no PaymentIntent id (I3).
  const stale = staleCheckDue(data, now);
  const check = data.staleCheck as { status?: unknown } | null | undefined;
  return stale && typeof check?.status === 'string' && STALE_RELEASES.has(check.status);
}

const COUNTED_LIST = COUNTED_STATUSES as string[];
const FAILED_PRECONDITION = 9;

/**
 * The guest's attempts in a counted status. `guestId ==` with `status in` is
 * equality-only, served by merging single-field indexes (no composite index).
 * If Firestore still refuses it for want of an index, the whole history is
 * read instead (filtered in memory below) and the refusal logged.
 */
async function countedAttempts(guestId: string) {
  try {
    return await rentCollectionAttemptCollection
      .where('guestId', '==', guestId)
      .where('status', 'in', COUNTED_LIST)
      .get();
  } catch (err) {
    if ((err as { code?: unknown } | null)?.code !== FAILED_PRECONDITION) throw err;
    logger.error('inFlightCap: narrowed attempts query refused, reading every attempt', {
      guestId,
      err: (err as Error)?.message,
    });
    return rentCollectionAttemptCollection.where('guestId', '==', guestId).get();
  }
}

/** Whether an attempt's amount is still in flight for the cap. Throws on a failed read. */
async function counts(data: Record<string, unknown>, now: number): Promise<boolean> {
  if (!COUNTED_STATUSES.includes(data.status)) return false;
  if (data.reconciledAt != null && releasedWithoutRead(data)) return false;
  if (noMoneyMoved(data, now)) return false;
  const intentId = data.paymentIntentId;
  if (typeof intentId !== 'string' || intentId === '') return true;
  return (await paymentState(intentId)) === 'open';
}

/** Cents of the guest's own autopay still in flight. Infinity if an amount is malformed. */
export async function inFlightAutopayCents(guestId: string, now: Date): Promise<number> {
  const snapshot = await countedAttempts(guestId);
  const amounts = await Promise.all(
    snapshot.docs.map(async (doc) => {
      const data = doc.data() ?? {};
      if (!(await counts(data, now.getTime()))) return 0;
      const amount = data.amountCents;
      return typeof amount === 'number' && Number.isFinite(amount) && amount >= 0
        ? amount
        : Infinity;
    }),
  );
  return amounts.reduce((sum, cents) => sum + cents, 0);
}

/** What is owed now, by payments.ts step 3c's rule. NaN when malformed. */
async function owedCentsNow(guestId: string): Promise<number> {
  const snap = await guestCollection.doc(guestId).get();
  if (!snap.exists) throw new Error('guest doc missing on re-read');
  const data = (snap.data() ?? {}) as { rentOwed?: unknown; choreFees?: unknown };
  const parts = [data.rentOwed ?? 0, data.choreFees ?? 0];
  if (!parts.every((p): p is number => typeof p === 'number' && Number.isFinite(p))) return NaN;
  return Math.max(Math.ceil(parts[0] + parts[1]), 0);
}

interface CapRequest {
  guestId: string;
  amount: number;
  now: Date;
}

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;
/** Written for residents: the app shows these as they are (details.userFacing). */
export const USER_FACING = { userFacing: true };
const refuse = (message: string) => new HttpsError('failed-precondition', message, USER_FACING);

/**
 * Refuses a manual payment above what is owed now less the guest's in-flight
 * autopay. Call only after authorization: the messages reveal amounts.
 *
 * The attempts are read BEFORE the balance. The webhook lowers rentOwed and
 * applies the payment in one transaction, so a commit landing between the
 * reads is counted in both (refuses), never in neither (would widen the cap).
 */
export async function assertWithinInFlightCap(r: CapRequest): Promise<void> {
  let inFlight: number;
  let owed: number;
  try {
    inFlight = await inFlightAutopayCents(r.guestId, r.now);
    owed = await owedCentsNow(r.guestId);
  } catch (err) {
    logger.error('createPaymentIntent: in-flight autopay read failed', { guestId: r.guestId, err });
    throw new HttpsError(
      'unavailable',
      "We couldn't check your balance just now. Please try again shortly.",
      USER_FACING,
    );
  }
  if (!Number.isFinite(inFlight) || !Number.isFinite(owed)) {
    logger.error('createPaymentIntent: malformed in-flight amount or balance', {
      guestId: r.guestId,
    });
    throw refuse("This balance can't be paid online right now. Please contact your house manager.");
  }
  const inFlightCents = Math.ceil(inFlight);
  if (inFlightCents === 0) {
    if (owed === 0) throw refuse('Nothing is owed right now, so there is nothing to pay.');
    if (r.amount > owed) {
      throw refuse(
        `This payment is more than the ${usd(owed)} owed. Please enter a smaller amount.`,
      );
    }
    return;
  }
  const capCents = owed - inFlightCents;
  if (capCents <= 0) {
    throw refuse(
      `An autopay payment of ${usd(
        inFlightCents,
      )} is still processing. Nothing more can be paid until it clears.`,
    );
  }
  if (r.amount > capCents) {
    throw refuse(
      `${usd(inFlightCents)} from autopay is still processing, so the most you can pay now is ${usd(
        capCents,
      )}.`,
    );
  }
}
