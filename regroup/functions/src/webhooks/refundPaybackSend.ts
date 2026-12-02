/**
 * Sending a payback (refundPaybackPay.ts): the send claim, and recording how
 * a try ended. Split from refundPaybackOwed.ts, which holds the record.
 */
import * as admin from 'firebase-admin';
import {
  dueCents,
  fromDoc,
  paybackRef,
  SEND_CLAIM_MS,
  type OwedPayback,
} from './refundPaybackOwed';

export async function markPaybackPaid(
  db: admin.firestore.Firestore,
  refundId: string,
  paybackTransferId: string | null,
): Promise<void> {
  await paybackRef(db, refundId).update({
    status: 'paid',
    paybackTransferId,
    sending: null,
    paidAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

/**
 * A transfer attempt that didn't go through: the payback stays owed. Only a
 * definite refusal (nothing was made) frees the send claim, and only the
 * claim this try took (`claimAtMs`), and moves the next try to a new key.
 * After an ambiguous answer the claim stays, so no offset is taken until a
 * later try has looked for the transfer; the count moves a try after the
 * second such answer to a new key.
 */
export async function markPaybackAttempt(
  db: admin.firestore.Firestore,
  refundId: string,
  errorCode: string | null,
  definite: boolean,
  claimAtMs: number,
  /** A definite answer that may still follow a request that ran (a key reused): keep the claim. */
  keepClaim = false,
): Promise<void> {
  await db.runTransaction(async (txn) => {
    const snap = await txn.get(paybackRef(db, refundId));
    if (!snap.exists) return;
    const p = fromDoc(snap.data() ?? {});
    const ours = p.sending !== null && p.sending.atMs === claimAtMs;
    txn.update(paybackRef(db, refundId), {
      attempts: admin.firestore.FieldValue.increment(1),
      ...(definite
        ? { refusals: p.refusals + 1, ...(ours && !keepClaim ? { sending: null } : {}) }
        : { ambiguous: p.ambiguous + 1 }),
      lastErrorCode: errorCode,
      lastAttemptAt: admin.firestore.FieldValue.serverTimestamp(),
    });
  });
}

export type SendClaim =
  | { kind: 'send'; cents: number; record: OwedPayback; atMs: number }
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
    const snap = await txn.get(paybackRef(db, refundId));
    if (!snap.exists) return { kind: 'nothingDue', record: null };
    const p = fromDoc(snap.data() ?? {});
    if (p.status === 'paid') return { kind: 'paid' };
    if (p.sending && nowMs - p.sending.atMs < SEND_CLAIM_MS) return { kind: 'busy' };
    const record = { ...p, amountCents: Math.max(p.amountCents, amountCents) };
    const cents = dueCents(record);
    // One write per transaction to the record.
    if (cents <= 0) {
      if (record.amountCents !== p.amountCents) {
        txn.update(paybackRef(db, refundId), { amountCents: record.amountCents });
      }
      return { kind: 'nothingDue', record };
    }
    txn.update(paybackRef(db, refundId), {
      amountCents: record.amountCents,
      sending: { cents, atMs: nowMs },
    });
    return { kind: 'send', cents, record, atMs: nowMs };
  });
}
