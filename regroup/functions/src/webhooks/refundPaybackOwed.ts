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
 *
 * Sending is claimed in a transaction (`sending: {cents, atMs}`) before the
 * transfer is created, and an offset is refused (the event fails and Stripe
 * retries it) while any claim is on the record, of any age: the money may
 * have gone, and an offset taken from it would be paid to the house anyway.
 * A claim older than SEND_CLAIM_MS may be taken over by the next try, which
 * first looks for the transfer by its metadata: that is what clears an old
 * claim (paid, or a definite refusal), and the hourly retry makes sure one
 * comes. Once the payback is paid, a later share is reversed from its
 * transfer instead.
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
  /** A refund's whole share when it was taken in parts, by `refund:{id}` (completes a partial run). */
  wanted: Record<string, number>;
  /** The charge's transfer to the house, and the reversal Stripe made for a reverse_transfer refund. */
  transferId: string;
  stripeReversalId: string | null;
  destination: string;
  currency: string;
  idempotencyKey: string;
  paybackTransferId: string | null;
  /**
   * Set while a transfer is being sent, and kept after an answer that may
   * hide a transfer (a lost response, a 5xx, a 409) until a later try finds
   * the transfer or Stripe refuses it outright.
   */
  sending: { cents: number; atMs: number } | null;
  /** Definite refusals so far; each moves the next try to a new idempotency key. */
  refusals: number;
  owedSinceMs: number;
  overdueLogged: boolean;
}

/** How long a send claim holds before another run may claim the payback again. */
export const SEND_CLAIM_MS = 5 * 60 * 1000;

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
    wanted: data.wanted && typeof data.wanted === 'object' ? data.wanted : {},
    transferId: String(data.transferId ?? ''),
    stripeReversalId: typeof data.stripeReversalId === 'string' ? data.stripeReversalId : null,
    destination: String(data.destination ?? ''),
    currency: String(data.currency ?? 'usd'),
    idempotencyKey: String(data.idempotencyKey),
    paybackTransferId: typeof data.paybackTransferId === 'string' ? data.paybackTransferId : null,
    sending:
      data.sending && typeof data.sending === 'object'
        ? { cents: Number(data.sending.cents ?? 0), atMs: Number(data.sending.atMs ?? 0) }
        : null,
    refusals: Number(data.refusals ?? 0),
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
    | 'status'
    | 'offsets'
    | 'wanted'
    | 'paybackTransferId'
    | 'sending'
    | 'refusals'
    | 'owedSinceMs'
    | 'overdueLogged'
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
      wanted: {},
      sending: null,
      refusals: 0,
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
    sending: null,
    paidAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/**
 * A transfer attempt that didn't go through: the payback stays owed. Only a
 * definite refusal (nothing was made) frees the send claim and moves the next
 * try to a new key; after an ambiguous answer the claim stays, so no offset
 * is taken until a later try has looked for the transfer.
 */
export async function markPaybackAttempt(
  db: admin.firestore.Firestore,
  refundId: string,
  errorCode: string | null,
  definite: boolean,
): Promise<void> {
  await ref(db, refundId).update({
    attempts: admin.firestore.FieldValue.increment(1),
    ...(definite ? { sending: null, refusals: admin.firestore.FieldValue.increment(1) } : {}),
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

/** A payback that is being sent (or was, by a run that died): no offset may be taken now. */
export class PaybackSending extends Error {
  constructor(refundId: string) {
    super(`refundPayback: payback ${refundId} is being sent; retry once it is recorded`);
  }
}

/**
 * Takes up to `cents` of this tag's share from a payback still owed, instead
 * of a reversal, and records the share's whole (`wantedCents`) for a refund.
 * Once per tag: an offset already recorded is returned as it is (callers skip
 * paybacks whose offset they already counted). Throws PaybackSending while a
 * send claim is on the record. Returns the cents recorded for the tag.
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
    if (p.sending) throw new PaybackSending(refundId);
    const take = Math.max(0, Math.min(cents, dueCents(p)));
    if (take > 0) {
      txn.update(ref(db, refundId), {
        [`offsets.${key}`]: take,
        ...(tag.wantedCents !== undefined ? { [`wanted.${key}`]: tag.wantedCents } : {}),
      });
    }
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

export type SendClaim =
  | { kind: 'send'; cents: number; record: OwedPayback }
  | { kind: 'paid' }
  | { kind: 'nothingDue'; record: OwedPayback | null }
  | { kind: 'busy' };

/**
 * Claims the payback for sending `amountCents` less offsets (raising the
 * recorded amount when more was reversed for the refund since it was
 * recorded). One transaction, so no offset lands between the amount and the
 * claim; a live claim held by another run answers `busy`.
 */
export async function claimPaybackSend(
  db: admin.firestore.Firestore,
  refundId: string,
  amountCents: number,
  nowMs: number = Date.now(),
): Promise<SendClaim> {
  return db.runTransaction(async (txn): Promise<SendClaim> => {
    const snap = await txn.get(ref(db, refundId));
    if (!snap.exists) return { kind: 'nothingDue', record: null };
    const p = fromDoc(snap.data() ?? {});
    if (p.status === 'paid') return { kind: 'paid' };
    if (p.sending && nowMs - p.sending.atMs < SEND_CLAIM_MS) return { kind: 'busy' };
    const record = { ...p, amountCents: Math.max(p.amountCents, amountCents) };
    const cents = dueCents(record);
    if (record.amountCents !== p.amountCents) {
      txn.update(ref(db, refundId), { amountCents: record.amountCents });
    }
    if (cents <= 0) return { kind: 'nothingDue', record };
    txn.update(ref(db, refundId), {
      amountCents: record.amountCents,
      sending: { cents, atMs: nowMs },
    });
    return { kind: 'send', cents, record };
  });
}
