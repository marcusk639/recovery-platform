/**
 * What Regroup owes a house for a refund that failed (owner decision
 * 2026-12-02, "Split them"): the payback is recorded as owed before any money
 * moves, so the rest of a failed refund (the resident's balance, the audit
 * record, the owners' push) never waits on the platform's Stripe balance.
 *
 * `refundPaybacks/{refundId}`, server-only (the rules' default deny, as
 * paymentDisputes): the house, its account, the amount, a fixed transfer
 * idempotency key and `status` `owed` until the transfer exists, then `paid`.
 * The webhook tries the transfer at once; scheduled/refundPaybackRetry.ts
 * retries what is still owed.
 *
 * An owed payback is house money a later refund or dispute on the same charge
 * can take instead of reversing it (the house hasn't received it yet): that is
 * recorded as an offset (`offsets.{refund|dispute}:{id}`, once per id) and
 * lowers what is paid. Offsets count in the running totals exactly like
 * reversals, so the house's share is never taken twice.
 */
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import type { ReversalTag } from './refundPayback';

export const REFUND_PAYBACKS = 'refundPaybacks';

/** Stripe ids are [A-Za-z0-9_]; anything else would write a wrong field path. */
const SAFE_ID = /^[A-Za-z0-9_]+$/;

export interface OwedPayback {
  refundId: string;
  chargeId: string;
  status: 'owed' | 'paid';
  amountCents: number;
  /** What later refunds and disputes took from it instead of a reversal, by `{reason}:{id}`. */
  offsets: Record<string, number>;
  destination: string;
  currency: string;
  idempotencyKey: string;
  paybackTransferId: string | null;
  owedSinceMs: number;
  overdueLogged: boolean;
}

export const offsetKey = (tag: Pick<ReversalTag, 'reason' | 'id'>): string =>
  `${tag.reason}:${tag.id}`;

/** What the payback still has to pay after offsets. */
export const dueCents = (p: Pick<OwedPayback, 'amountCents' | 'offsets'>): number =>
  Math.max(0, p.amountCents - Object.values(p.offsets).reduce((s, c) => s + Number(c || 0), 0));

/** What offsets on the charge's paybacks took for this refund or dispute. */
export const offsetFor = (
  paybacks: readonly OwedPayback[],
  tag: Pick<ReversalTag, 'reason' | 'id'>,
) => paybacks.reduce((sum, p) => sum + Number(p.offsets[offsetKey(tag)] ?? 0), 0);

function fromDoc(data: admin.firestore.DocumentData): OwedPayback {
  return {
    refundId: String(data.refundId),
    chargeId: String(data.chargeId),
    status: data.status === 'paid' ? 'paid' : 'owed',
    amountCents: Number(data.amountCents ?? 0),
    offsets: data.offsets && typeof data.offsets === 'object' ? data.offsets : {},
    destination: String(data.destination ?? ''),
    currency: String(data.currency ?? 'usd'),
    idempotencyKey: String(data.idempotencyKey),
    paybackTransferId: typeof data.paybackTransferId === 'string' ? data.paybackTransferId : null,
    owedSinceMs: Number(data.owedSinceMs ?? 0),
    overdueLogged: data.overdueLoggedAt !== undefined && data.overdueLoggedAt !== null,
  };
}

const ref = (db: admin.firestore.Firestore, refundId: string) =>
  db.collection(REFUND_PAYBACKS).doc(refundId);

export async function readPayback(
  db: admin.firestore.Firestore,
  refundId: string,
): Promise<OwedPayback | null> {
  const snap = await ref(db, refundId).get();
  return snap.exists ? fromDoc(snap.data() ?? {}) : null;
}

/** Records the payback as owed, once; an existing record (owed or paid) is kept. */
export async function recordOwedPayback(
  db: admin.firestore.Firestore,
  p: Omit<
    OwedPayback,
    'status' | 'offsets' | 'paybackTransferId' | 'owedSinceMs' | 'overdueLogged'
  > & {
    houseId: string | null;
    paymentIntentId: string | null;
  },
  nowMs: number = Date.now(),
): Promise<OwedPayback> {
  if (!SAFE_ID.test(p.refundId)) throw new Error('refundPaybackOwed: unexpected refund id');
  return db.runTransaction(async (txn) => {
    const snap = await txn.get(ref(db, p.refundId));
    if (snap.exists) return fromDoc(snap.data() ?? {});
    const data = {
      ...p,
      status: 'owed',
      offsets: {},
      owedSinceMs: nowMs,
      attempts: 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
    };
    txn.set(ref(db, p.refundId), data);
    return fromDoc(data);
  });
}

export async function markPaybackPaid(
  db: admin.firestore.Firestore,
  refundId: string,
  paybackTransferId: string | null,
): Promise<void> {
  await ref(db, refundId).update({
    status: 'paid',
    paybackTransferId,
    paidAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/** A transfer attempt Stripe refused or couldn't answer: the payback stays owed. */
export async function markPaybackAttempt(
  db: admin.firestore.Firestore,
  refundId: string,
  errorCode: string | null,
): Promise<void> {
  await ref(db, refundId).update({
    attempts: admin.firestore.FieldValue.increment(1),
    lastErrorCode: errorCode,
    lastAttemptAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function markPaybackOverdueLogged(
  db: admin.firestore.Firestore,
  refundId: string,
): Promise<void> {
  await ref(db, refundId).update({ overdueLoggedAt: admin.firestore.FieldValue.serverTimestamp() });
}

export async function owedPaybacksForCharge(
  db: admin.firestore.Firestore,
  chargeId: string,
): Promise<OwedPayback[]> {
  const snap = await db.collection(REFUND_PAYBACKS).where('chargeId', '==', chargeId).get();
  return snap.docs.map((d) => fromDoc(d.data()));
}

export async function paybacksStillOwed(db: admin.firestore.Firestore): Promise<OwedPayback[]> {
  const snap = await db.collection(REFUND_PAYBACKS).where('status', '==', 'owed').get();
  return snap.docs.map((d) => fromDoc(d.data()));
}

/**
 * Takes up to `cents` of this tag's share from a payback still owed, instead
 * of a reversal. Once per tag: an existing offset is returned as it is.
 * Returns the cents taken.
 */
export async function settleFromOwed(
  db: admin.firestore.Firestore,
  refundId: string,
  tag: ReversalTag,
  cents: number,
): Promise<number> {
  if (!SAFE_ID.test(refundId) || !SAFE_ID.test(tag.id)) return 0;
  const key = offsetKey(tag);
  const taken = await db.runTransaction(async (txn) => {
    const snap = await txn.get(ref(db, refundId));
    if (!snap.exists) return 0;
    const p = fromDoc(snap.data() ?? {});
    if (p.offsets[key] !== undefined) return Number(p.offsets[key]);
    if (p.status !== 'owed') return 0;
    const take = Math.max(0, Math.min(cents, dueCents(p)));
    if (take > 0) txn.update(ref(db, refundId), { [`offsets.${key}`]: take });
    return take;
  });
  if (taken > 0) {
    logger.info('refundPayback: took a share from an owed payback', {
      refundId,
      reason: tag.reason,
      id: tag.id,
      chargeId: tag.chargeId,
      amount: taken,
    });
  }
  return taken;
}
