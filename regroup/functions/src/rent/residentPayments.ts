/**
 * A resident's own rent payment (callable createPaymentIntent), recorded
 * before its PaymentIntent is created, so the daily autopay job can hold the
 * amount while that payment may move money and is not yet applied to
 * rentOwed (scheduled/residentPaymentHolds.ts). Owner decision 2026-12-12.
 *
 * `resident-payment-records/{id}`, server-only (no firestore.rules match).
 * Not `rent-collection-attempts`: that collection's readers hold a `pending`
 * attempt as an autopay charge for up to 10 days, which an abandoned payment
 * sheet must not do, and the payment_intent.succeeded webhook rewrites any
 * attempt named by metadata.rentAttemptId. These records are named by
 * metadata.residentPaymentId instead, which the webhook does not read.
 *
 * The id is derived from the create's idempotency key, so a replayed request
 * (same key) reuses the record and sends identical metadata, which Stripe's
 * idempotent replay requires.
 */
import { createHash, randomUUID } from 'crypto';
import { logger } from 'firebase-functions';
import { ratsFirestore, residentPaymentCollection } from '../api/firestore';

export const residentPaymentId = (idempotencyKey: string): string =>
  `rp_${createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 40)}`;

export interface ResidentPaymentRecord {
  id: string;
  /** False when a replay found the record already there. */
  created: boolean;
  /** This request's write, when it created the record: only it may free it. */
  writeId?: string;
}

const alreadyExists = (err: unknown): boolean => {
  const e = err as { code?: unknown; message?: unknown } | undefined;
  return e?.code === 6 || (typeof e?.message === 'string' && e.message.includes('ALREADY_EXISTS'));
};

/** Record before the create. Throws if it cannot be written: no record, no charge. */
export async function recordResidentPayment(p: {
  idempotencyKey: string;
  guestId: string;
  houseId: string;
  amountCents: number;
  initiatedByUid: string;
  nowIso: string;
}): Promise<ResidentPaymentRecord> {
  const id = residentPaymentId(p.idempotencyKey);
  const writeId = randomUUID();
  try {
    await residentPaymentCollection.doc(id).create({
      source: 'resident',
      guestId: p.guestId,
      houseId: p.houseId,
      amountCents: p.amountCents,
      initiatedByUid: p.initiatedByUid,
      open: true,
      needsReconciliation: false,
      createdAt: p.nowIso,
      writeId,
    });
    return { id, created: true, writeId };
  } catch (err) {
    if (alreadyExists(err)) return { id, created: false };
    throw err;
  }
}

/** Whether a just-created PaymentIntent is tracked by an open record. */
export type Tracking = 'tracked' | 'closed' | 'unknown';

/**
 * Writes the PaymentIntent the create returned (a replay's is the same one)
 * onto the record, in a transaction that reads `open` (item 6, round 4, A).
 * The daily job's holds and race re-read see only open records, so a
 * PaymentIntent written onto a closed or freed record would be invisible to
 * autopay. On 'closed' (closed or freed meanwhile) or 'unknown' (the write
 * failed) nothing is written and the caller cancels the PaymentIntent before
 * its secret leaves. Never reopens a record. Never throws.
 */
export async function markResidentPaymentCreated(
  id: string,
  intent: { id: string; status: string },
): Promise<Tracking> {
  const ref = residentPaymentCollection.doc(id);
  try {
    return await ratsFirestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()?.open !== true) return 'closed' as const;
      tx.update(ref, { paymentIntentId: intent.id });
      return 'tracked' as const;
    });
  } catch (err) {
    logger.error('residentPayments: could not record the PaymentIntent', {
      recordId: id,
      intentId: intent.id,
      err: (err as Error)?.message,
    });
    return 'unknown';
  }
}

/** Errors with which Stripe made no PaymentIntent: the record is closed. */
const NOTHING_CREATED = new Set([
  'StripeCardError',
  'StripeInvalidRequestError',
  'StripeAuthenticationError',
  'StripePermissionError',
  'StripeRateLimitError',
]);

/**
 * A key another request is using (409 `idempotency_key_in_use`) or one Stripe
 * holds for other parameters (StripeIdempotencyError): this request made
 * nothing, but another request may have made a PaymentIntent under the same
 * key, so the record must stay open (round 4, A2).
 */
const keyConflict = (err: unknown): boolean => {
  const e = err as { type?: unknown; statusCode?: unknown; code?: unknown } | undefined;
  return (
    e?.type === 'StripeIdempotencyError' ||
    e?.statusCode === 409 ||
    e?.code === 'idempotency_key_in_use'
  );
};

/**
 * A failed create. Closes the record only when Stripe certainly made nothing
 * and the record is this request's own (a replay's belongs to the first).
 * Anything else stays open with no PaymentIntent id, for the daily job to
 * look up by metadata. Never throws.
 */
export async function markResidentPaymentFailed(
  record: ResidentPaymentRecord,
  err: unknown,
): Promise<void> {
  const type = (err as { type?: unknown } | undefined)?.type;
  if (!record.created || keyConflict(err) || typeof type !== 'string' || !NOTHING_CREATED.has(type))
    return;
  try {
    await residentPaymentCollection.doc(record.id).update({ open: false, failureType: type });
  } catch (updateErr) {
    logger.error('residentPayments: could not close a failed payment record', {
      recordId: record.id,
      err: (updateErr as Error)?.message,
    });
  }
}

/**
 * Closes a record that can no longer move money: refused before its create
 * (`refused_before_create`), or a replay whose PaymentIntent is canceled
 * (`canceled`). Never throws; a record left open with no PaymentIntent is
 * closed by the daily job once Stripe has none for it.
 */
export async function closeResidentPayment(id: string, closedReason: string): Promise<void> {
  try {
    await residentPaymentCollection.doc(id).update({ open: false, closedReason });
  } catch (err) {
    logger.error('residentPayments: could not close a payment record', {
      recordId: id,
      closedReason,
      err: (err as Error)?.message,
    });
  }
}

/**
 * Frees this request's own record after a refusal BEFORE any Stripe call (round
 * 4, D): its key never reached Stripe, so deleting it lets the same key be
 * used again, and successor keys are used up only by records that did. In a
 * transaction: only while it still has no PaymentIntent and is still this
 * request's write. A request that reused it meanwhile finds it gone at its
 * write-back and cancels its PaymentIntent (markResidentPaymentCreated).
 * Never throws: a record left behind holds for an hour and is closed by the
 * daily job once Stripe has none for it.
 */
export async function freeResidentPayment(record: ResidentPaymentRecord): Promise<void> {
  const ref = residentPaymentCollection.doc(record.id);
  try {
    await ratsFirestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const data = snap.data();
      if (!snap.exists || !data || record.writeId === undefined) return;
      if (data.writeId !== record.writeId || typeof data.paymentIntentId === 'string') return;
      tx.delete(ref);
    });
  } catch (err) {
    logger.error('residentPayments: could not free a refused payment record', {
      recordId: record.id,
      err: (err as Error)?.message,
    });
  }
}

/**
 * Marks a reused record whose key Stripe won't take again: it answered with a
 * cached error, or holds the key for other parameters (round 4, C). The next
 * request moves to a successor key (rent/startResidentPayment.ts). The record
 * stays open: its key may still have made a PaymentIntent, which the daily job
 * finds by metadata. Never throws.
 */
export async function markResidentPaymentKeySpent(id: string, nowIso: string): Promise<void> {
  try {
    await residentPaymentCollection.doc(id).update({ stripeKeySpentAt: nowIso });
  } catch (err) {
    logger.error('residentPayments: could not mark a spent key', {
      recordId: id,
      err: (err as Error)?.message,
    });
  }
}
