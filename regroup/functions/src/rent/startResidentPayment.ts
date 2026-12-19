/**
 * Starts a resident's manual payment for createPaymentIntent (item 6 review,
 * fixes 1a and 5, lead 2026-12-15).
 *
 * Write before read. The resident-payment record is written BEFORE the
 * in-flight cap (rent/inFlightCap.ts) reads the autopay attempts and the
 * balance. The daily job writes its attempt before re-reading the guest's
 * open records (scheduled/residentPaymentRace.ts). So whichever side writes
 * second reads the other's write, and a manual payment and an autopay charge
 * can't both go through against the same balance. A refusal frees (deletes)
 * this request's own record: its key never reached Stripe, so the same key
 * can be used again (round 4, D; freeResidentPayment checks it still has no
 * PaymentIntent and is still this request's write).
 *
 * Closed records stay closed. A closed record is never reopened and never
 * replayed: a replay of a canceled PaymentIntent would hand out a dead sheet,
 * and reopening one would revive a payment autopay already canceled. A
 * same-key request whose record is closed, belongs to another guest, house or
 * amount, is over a day old (Stripe's key retention), or whose key Stripe
 * would not take again (`stripeKeySpentAt`, round 4, C), moves to the
 * successor key `<key>~1`, `~2`, …: deterministic, so a double
 * tap still lands on one record and one PaymentIntent. A record that can't be
 * read is treated the same way.
 *
 * Replay. An open, matching record whose create already returned a
 * PaymentIntent, under a day old, is a same-key replay: Stripe answers with
 * that PaymentIntent, no new money can move, and the cap is skipped
 * (createPaymentIntent step 6 then reads its current status).
 */
import { logger } from 'firebase-functions';
import type { FunctionsErrorCode } from 'firebase-functions/v2/https';
import { HttpsError } from '../util/sentry/https';
import { residentPaymentCollection } from '../api/firestore';
import { assertWithinInFlightCap } from './inFlightCap';
import {
  ResidentPaymentRecord,
  Tracking,
  freeResidentPayment,
  recordResidentPayment,
  residentPaymentId,
} from './residentPayments';

/** Written for residents: the app shows these as they are (details.userFacing). */
const USER_FACING = { userFacing: true };
/** Successor keys per base key; past them the request is refused. */
export const MAX_SUCCESSORS = 10;
/** Stripe keeps an idempotency key for at least 24 hours. */
const REPLAY_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface StartRequest {
  baseKey: string;
  guestId: string;
  houseId: string;
  amount: number;
  initiatedByUid: string;
  now: Date;
}

export interface StartedPayment {
  record: ResidentPaymentRecord;
  /** The key the create must use: the base key or a successor. */
  idempotencyKey: string;
}

type Existing = 'replay' | 'reuse' | 'replace';

/** What an existing record under this key means for this request. Never throws. */
async function judgeExisting(id: string, r: StartRequest): Promise<Existing> {
  try {
    const snap = await residentPaymentCollection.doc(id).get();
    if (!snap.exists || snap.get('open') === false) return 'replace';
    const mine =
      snap.get('guestId') === r.guestId &&
      snap.get('houseId') === r.houseId &&
      snap.get('amountCents') === r.amount;
    if (!mine || snap.get('stripeKeySpentAt') != null) return 'replace';
    // Past Stripe's key retention a same-key create is a new PaymentIntent (E).
    const createdAt = Date.parse(String(snap.get('createdAt') ?? ''));
    if (!(r.now.getTime() - createdAt < REPLAY_WINDOW_MS)) return 'replace';
    // No PaymentIntent yet: a create in flight, or one whose outcome is unknown.
    return typeof snap.get('paymentIntentId') === 'string' ? 'replay' : 'reuse';
  } catch (err) {
    logger.error('createPaymentIntent: could not read the payment record, using a new one', {
      recordId: id,
      err: (err as Error)?.message,
    });
    return 'replace';
  }
}

async function record(r: StartRequest, idempotencyKey: string): Promise<ResidentPaymentRecord> {
  try {
    return await recordResidentPayment({
      idempotencyKey,
      guestId: r.guestId,
      houseId: r.houseId,
      amountCents: r.amount,
      initiatedByUid: r.initiatedByUid,
      nowIso: r.now.toISOString(),
    });
  } catch (err) {
    logger.error('createPaymentIntent: could not record the payment', { guestId: r.guestId, err });
    throw new HttpsError('internal', "Couldn't start the payment. Please try again.");
  }
}

/** The record (written first), then the cap. Throws an HttpsError on refusal. */
export async function startResidentPayment(r: StartRequest): Promise<StartedPayment> {
  for (let n = 0; n <= MAX_SUCCESSORS; n += 1) {
    const idempotencyKey = n === 0 ? r.baseKey : `${r.baseKey}~${n}`;
    const rec = await record(r, idempotencyKey);
    if (!rec.created) {
      const existing = await judgeExisting(residentPaymentId(idempotencyKey), r);
      if (existing === 'replace') continue;
      if (existing === 'replay') return { record: rec, idempotencyKey };
    }
    try {
      await assertWithinInFlightCap({ guestId: r.guestId, amount: r.amount, now: r.now });
    } catch (err) {
      // Refused before any Stripe call: free this request's own record, so the
      // key isn't used up (round 4, D). Another request's open one may be
      // mid-create and is left alone.
      if (rec.created) await freeResidentPayment(rec);
      throw err;
    }
    return { record: rec, idempotencyKey };
  }
  throw new HttpsError(
    'failed-precondition',
    'This payment has been started too many times today. Please try again tomorrow or contact your house manager.',
    USER_FACING,
  );
}

/** A refusal after Stripe was reached, for the resident: tap again (a new key). */
export const RESTART_MESSAGE = "This payment couldn't be started. Please tap Pay again.";

/**
 * Stripe won't take this key again: it answered from its cache (an
 * `Idempotent-Replayed` error) or holds it for other parameters (a 400
 * StripeIdempotencyError; a 409 is a key in use by another request, not
 * spent). Round 4, C.
 */
export function isSpentKeyError(err: unknown): boolean {
  const e = err as {
    type?: unknown;
    statusCode?: unknown;
    headers?: Record<string, unknown>;
  } | null;
  if (e?.headers?.['idempotent-replayed'] === 'true') return true;
  return e?.type === 'StripeIdempotencyError' && e?.statusCode !== 409;
}

/**
 * A PaymentIntent no open record tracks (its record was closed or freed
 * meanwhile, or the write-back failed: round 4, A) is invisible to autopay.
 * Its secret hasn't left, so it is canceled and the request refused. A failed
 * cancel is logged with ids; the PaymentIntent was never confirmed.
 */
export async function refuseUntracked(
  cancel: (intentId: string) => Promise<unknown>,
  intentId: string,
  recordId: string,
  tracking: Tracking,
): Promise<HttpsError> {
  try {
    await cancel(intentId);
  } catch (err) {
    logger.error('createPaymentIntent: could not cancel a PaymentIntent no open record tracks', {
      intentId,
      recordId,
      tracking,
      err: (err as Error)?.message,
    });
  }
  return tracking === 'closed'
    ? new HttpsError('failed-precondition', RESTART_MESSAGE, USER_FACING)
    : new HttpsError(
        'unavailable',
        "We couldn't start the payment just now. Please try again shortly.",
        USER_FACING,
      );
}

/** The HttpsError code for a Stripe error type; its message is never passed on. */
const SANITIZED_CODE: Record<string, FunctionsErrorCode> = {
  StripeInvalidRequestError: 'invalid-argument',
  StripeRateLimitError: 'resource-exhausted',
  StripeConnectionError: 'unavailable',
};

/**
 * A failed create for createPaymentIntent's client (round 5, I4). Stripe's
 * card errors are written for cardholders ("Your card was declined.") and
 * pass through, marked. Any other Stripe message can carry account ids or
 * internals, so the client gets a generic one, unmarked, and the full error
 * is logged here by ids. (util/stripe.ts mapStripeError, used elsewhere, is
 * unchanged.)
 */
export function sanitizedCreateError(
  err: unknown,
  ids: { guestId: string; recordId: string },
  step: 'create' | 'read-back' = 'create',
): HttpsError {
  const e = err as { type?: unknown; message?: unknown } | null;
  if (e?.type === 'StripeCardError' && typeof e.message === 'string' && e.message !== '') {
    return new HttpsError('failed-precondition', e.message, USER_FACING);
  }
  logger.error(`createPaymentIntent: PaymentIntent ${step} failed`, { ...ids, err });
  const code = (typeof e?.type === 'string' && SANITIZED_CODE[e.type]) || 'internal';
  return new HttpsError(code, "Couldn't start the payment. Please try again.");
}
