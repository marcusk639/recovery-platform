/**
 * Cents held per guest by their own rent payments (createPaymentIntent,
 * rent/residentPayments.ts) that may have moved money and are not yet
 * applied to rentOwed. Owner decision 2026-12-12: autopay subtracts them, so
 * it never charges a balance the resident is already paying.
 *
 * It holds on what Stripe says now, not on the record existing, so an
 * abandoned payment sheet does not block autopay:
 *   processing, requires_capture, any unknown status, or no answer -> held,
 *     for Stripe's amount
 *   succeeded: held until payments/{id} has rentApplied, then closed
 *   requires_action: held for MID_FLOW_MS (a card authentication takes minutes)
 *   requires_payment_method, requires_confirmation, and requires_action
 *     after MID_FLOW_MS: not held, but the resident could still confirm it
 *     (an open sheet, ACH microdeposits verified days later). So it is listed
 *     to be canceled before autopay charges that resident; if the cancel
 *     fails (they may have just paid) autopay skips them that run.
 *     Past STALE_IN_FLIGHT_MS it is canceled anyway and the record closed;
 *     a failed cancel there holds.
 *   canceled: closed
 * A record with no PaymentIntent id (the create threw an unknown error or
 * the write-back failed) is held for CREATE_WINDOW_MS (the create may be in
 * progress), then looked up by metadata.residentPaymentId: none found closes
 * it (the create never took effect), in a transaction that requires it still
 * untouched; a close that fails or finds it changed holds the guest for the
 * run (closeNoIntent, round 5); a found one is tracked as above.
 * Held past STALE_IN_FLIGHT_MS: flagged needsReconciliation, re-flagged
 * whenever found cleared. The scheduler never writes rentOwed.
 *
 * Reads only open records (`open == true`, a single-field query Firestore
 * indexes automatically), with one Stripe call each per run.
 */
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { ratsFirestore, residentPaymentCollection } from '../api/firestore';
import { paymentApplied } from './rentApplied';
import { STALE_IN_FLIGHT_MS } from './rentAttempts';

export const MID_FLOW_MS = 24 * 60 * 60 * 1000;
/** A record younger than this with no PaymentIntent id may still be mid-create. */
export const CREATE_WINDOW_MS = 60 * 60 * 1000;

export interface ResidentIntentLookup {
  retrieve(id: string): Promise<{ id: string; status: string; amount?: number }>;
  /** PaymentIntents whose metadata.residentPaymentId is this record id. */
  findByRecordId(recordId: string): Promise<Array<{ id: string; status: string; amount?: number }>>;
  cancel(id: string): Promise<unknown>;
}

export const stripeResidentLookup = (stripe: Stripe): ResidentIntentLookup => ({
  retrieve: (id) => stripe.paymentIntents.retrieve(id),
  findByRecordId: async (recordId) =>
    (
      await stripe.paymentIntents.search({
        query: `metadata["residentPaymentId"]:"${recordId}"`,
        limit: 10,
      })
    ).data,
  cancel: (id) => stripe.paymentIntents.cancel(id),
});

const SAFE_RECORD_ID = /^rp_[0-9a-f]{40}$/;
const UNPAID = new Set(['requires_payment_method', 'requires_confirmation']);
/** Statuses a resident can still confirm, so a later payment could move money. */
const CONFIRMABLE = new Set([...UNPAID, 'requires_action']);

interface OpenRecord {
  id: string;
  ref: { update(data: Record<string, unknown>): Promise<unknown> };
  data: () => Record<string, unknown> | undefined;
}

type Intent = { id: string; status: string; amount?: number };
type Verdict = {
  holds: boolean;
  update?: Record<string, unknown>;
  /** Stripe's amount, when known. */
  amount?: number;
  /** Cancel this PaymentIntent before autopay charges the resident. */
  cancelBeforeCharge?: string;
  /** Stripe has none for this id-less record: close it if still untouched (closeNoIntent). */
  closeNoIntent?: boolean;
};

/** Stripe's PaymentIntent for the record, or 'none' when it has none, or null when unknown. */
async function intentFor(
  doc: OpenRecord,
  data: Record<string, unknown>,
  lookup: ResidentIntentLookup,
): Promise<Intent | 'none' | null> {
  try {
    if (typeof data.paymentIntentId === 'string' && data.paymentIntentId !== '') {
      return await lookup.retrieve(data.paymentIntentId);
    }
    if (!SAFE_RECORD_ID.test(doc.id)) return null;
    const found = await lookup.findByRecordId(doc.id);
    if (found.length === 0) return 'none';
    // A PaymentIntent that may have moved money decides, then a confirmable one.
    return (
      found.find((p) => !CONFIRMABLE.has(p.status) && p.status !== 'canceled') ??
      found.find((p) => CONFIRMABLE.has(p.status)) ??
      found[0]
    );
  } catch (err) {
    logger.error('residentPaymentHolds: could not ask Stripe, holding', {
      recordId: doc.id,
      err: (err as Error)?.message,
    });
    return null;
  }
}

async function decide(
  doc: OpenRecord,
  data: Record<string, unknown>,
  age: number,
  lookup: ResidentIntentLookup,
): Promise<Verdict> {
  const noId = typeof data.paymentIntentId !== 'string' || data.paymentIntentId === '';
  if (noId && age <= CREATE_WINDOW_MS) return { holds: true }; // the create may be in progress
  const intent = await intentFor(doc, data, lookup);
  if (intent === null) return { holds: true };
  if (intent === 'none') return { holds: false, closeNoIntent: true };
  const known = noId ? { paymentIntentId: intent.id } : {};
  const amount = typeof intent.amount === 'number' ? intent.amount : undefined;
  if (intent.status === 'canceled') {
    return { holds: false, update: { ...known, open: false, closedReason: 'canceled' } };
  }
  if (intent.status === 'succeeded') {
    const applied = (await paymentApplied(intent.id, doc.id)) === 'yes';
    return applied
      ? { holds: false, update: { ...known, open: false, closedReason: 'applied' } }
      : { holds: true, update: known, amount };
  }
  if (!CONFIRMABLE.has(intent.status)) return { holds: true, update: known, amount };
  if (intent.status === 'requires_action' && age <= MID_FLOW_MS) {
    return { holds: true, update: known, amount };
  }
  if (age <= STALE_IN_FLIGHT_MS) return { holds: false, update: known, cancelBeforeCharge: intent.id };
  try {
    await lookup.cancel(intent.id); // abandoned: it can never move money now
    return { holds: false, update: { ...known, open: false, closedReason: 'abandoned_canceled' } };
  } catch (err) {
    // Most likely the resident just confirmed it: hold until Stripe says more.
    logger.error('residentPaymentHolds: could not cancel an abandoned payment, holding', {
      recordId: doc.id,
      err: (err as Error)?.message,
    });
    return { holds: true, update: known, amount };
  }
}

/**
 * Closes an id-less record Stripe has no PaymentIntent for (round 5, I1), in a
 * transaction: only while it is still open, still has no PaymentIntent and is
 * still the write this pass read. A resident's re-tap may have reused it
 * meanwhile, and its write-back (rent/residentPayments.ts) is a transaction
 * that reads `open`, so whichever commits first, the other sees it. False
 * when the close failed or lost the check: the caller then holds the guest.
 */
async function closeNoIntent(id: string, read: Record<string, unknown>): Promise<boolean> {
  const ref = residentPaymentCollection.doc(id);
  try {
    return await ratsFirestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const now = snap.data();
      if (!snap.exists || !now || now.open !== true || now.writeId !== read.writeId) return false;
      if (typeof now.paymentIntentId === 'string' && now.paymentIntentId !== '') return false;
      tx.update(ref, { open: false, closedReason: 'no_payment_intent' });
      return true;
    });
  } catch (err) {
    logger.error('residentPaymentHolds: could not close a record Stripe has no payment for, not charging', {
      recordId: id,
      err: (err as Error)?.message,
    });
    return false;
  }
}

export interface ResidentHolds {
  /** Cents held per guest. */
  byGuest: Map<string, number>;
  /** Unheld PaymentIntents the resident could still confirm, per guest. */
  cancelBeforeCharge: Map<string, string[]>;
  /**
   * Every open record this pass decided, by id, with the writeId it read: one
   * it didn't, or re-created since (a new writeId), is new (residentPaymentRace.ts).
   */
  seen: ReadonlyMap<string, unknown>;
}

/** The holds. Throws only if the open records cannot be read. */
export async function loadResidentPaymentHolds(
  now: Date,
  lookup: ResidentIntentLookup,
): Promise<ResidentHolds> {
  const snapshot = await residentPaymentCollection.where('open', '==', true).get();
  const byGuest = new Map<string, number>();
  const toCancel = new Map<string, string[]>();
  const seen = new Map<string, unknown>(
    (snapshot.docs as OpenRecord[]).map((doc) => [doc.id, (doc.data() ?? {}).writeId]),
  );
  await Promise.all(
    (snapshot.docs as OpenRecord[]).map(async (doc) => {
      const data = doc.data() ?? {};
      const createdAt = Date.parse(typeof data.createdAt === 'string' ? data.createdAt : '');
      const age = Number.isFinite(createdAt) ? now.getTime() - createdAt : Infinity;
      let verdict = await decide(doc, data, age, lookup);
      // Not closed (failed, or touched meanwhile): no autopay charge for the guest this run.
      if (verdict.closeNoIntent && !(await closeNoIntent(doc.id, data))) {
        verdict = { holds: true, amount: Infinity };
      }
      const flag = verdict.holds && age > STALE_IN_FLIGHT_MS && data.needsReconciliation !== true;
      const update = { ...verdict.update, ...(flag ? { needsReconciliation: true } : {}) };
      if (flag)
        logger.error('residentPaymentHolds: payment held past the cutoff', { recordId: doc.id });
      if (Object.keys(update).length > 0) {
        await doc.ref
          .update(update)
          .catch((err: Error) =>
            logger.error('residentPaymentHolds: could not update record', {
              recordId: doc.id,
              err: err?.message,
            }),
          );
      }
      if (typeof data.guestId !== 'string') return;
      if (verdict.cancelBeforeCharge) {
        const list = toCancel.get(data.guestId) ?? [];
        toCancel.set(data.guestId, [...list, verdict.cancelBeforeCharge]);
      }
      if (!verdict.holds) return;
      const recorded = Number.isFinite(data.amountCents) ? (data.amountCents as number) : Infinity;
      const amount = verdict.amount ?? recorded;
      byGuest.set(data.guestId, (byGuest.get(data.guestId) ?? 0) + amount);
    }),
  );
  return { byGuest, cancelBeforeCharge: toCancel, seen };
}

/**
 * Cancels the guest's confirmable, unheld PaymentIntents before autopay
 * charges them. False if any cancel fails: the resident may have just paid,
 * so autopay skips them this run. Never throws.
 */
export async function cancelBeforeCharge(
  guestId: string,
  holds: ResidentHolds,
  lookup: ResidentIntentLookup,
): Promise<boolean> {
  for (const intentId of holds.cancelBeforeCharge.get(guestId) ?? []) {
    try {
      await lookup.cancel(intentId);
    } catch (err) {
      logger.error('residentPaymentHolds: could not cancel an open resident payment, not charging', {
        guestId,
        intentId,
        err: (err as Error)?.message,
      });
      return false;
    }
  }
  return true;
}
