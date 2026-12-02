/**
 * paymentDisputes/{disputeId}: the platform's record of a dispute on a rent
 * payment. Server-only (no rules match, so every client is denied). Named
 * apart from `disputes` and `house-disputes`, which belong to the house
 * activity-dispute model.
 *
 * One transaction per event upserts the record from the dispute, marks a rent
 * payment `disputed`, and decides whether this stage's notice is still due
 * (paymentDisputeNotice.ts). A due stage is claimed in that transaction
 * (`noticeClaims.{stage}`), so two events arriving together send it once.
 * It is added to `noticesSent` only after its push was delivered
 * (markNoticeSent); an undelivered push releases the claim (releaseNoticeClaim)
 * for the retry, and a claim left by a crash expires after NOTICE_CLAIM_MS, so
 * the worst case is a repeated push, never a lost one. Once the record is
 * closed, earlier stages are never told.
 */
import * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { evidenceStateFor, opensNewWindow } from '../disputes/evidenceState';
import { noticeDue, type DisputeStage } from './paymentDisputeNotice';

/** What the handler learned about the disputed payment from its charge. */
export interface DisputePayment {
  chargeId: string;
  paymentIntentId: string | null;
  houseId: string | null;
  /** charge.payment_method_details.type, e.g. card or us_bank_account. */
  method: string | null;
  /** What the dispute reversal took back from the house (0 when none). */
  takenCents: number;
  /**
   * A rent charge (a house transfer or a house/guest in its metadata). Only
   * these touch `payments` and rent; a dispute on an operator's subscription
   * invoice is recorded and nothing else.
   */
  isRent: boolean;
}

/** Statuses after which nothing about the dispute changes. */
export const CLOSED_STATUSES: ReadonlySet<string> = new Set([
  'won',
  'lost',
  'warning_closed',
  'prevented',
]);
// Stages still told on a closed record: the decision itself, and an ACH
// reversal (final from the start, so it can arrive with the record 'lost').
const CLOSING_STAGES = new Set(['won', 'lost', 'achFinal']);

/** How long a claimed notice stays claimed if its event dies before releasing it. */
export const NOTICE_CLAIM_MS = 10 * 60 * 1000;

const claimIsLive = (claim: unknown, nowMs: number): boolean =>
  typeof claim === 'number' && nowMs - claim < NOTICE_CLAIM_MS;

const recordRef = (db: admin.firestore.Firestore, disputeId: string) =>
  db.collection('paymentDisputes').doc(disputeId);

/** The stored record's status, or null when there is none. */
export async function storedDisputeStatus(
  db: admin.firestore.Firestore,
  disputeId: string,
): Promise<string | null> {
  const snap = await recordRef(db, disputeId).get();
  const status = snap.exists ? snap.data()?.status : null;
  return typeof status === 'string' ? status : null;
}

/**
 * What the record says about this stage's notice: `due` (claimed now by this
 * event, so send it), `notDue` (told already, suppressed, or no stage) or
 * `held` (due, but another event holds a live claim: fail this event so
 * Stripe retries it after that one finishes or its claim expires).
 */
export type NoticeState = 'due' | 'notDue' | 'held';

/** Upserts the record and claims the stage's notice when it is due. */
export async function recordDisputeStage(
  db: admin.firestore.Firestore,
  dispute: Stripe.Dispute,
  payment: DisputePayment,
  stage: DisputeStage | null,
): Promise<NoticeState> {
  const ref = recordRef(db, dispute.id);
  const now = admin.firestore.FieldValue.serverTimestamp();
  const dueBy = dispute.evidence_details?.due_by;

  return db.runTransaction(async (txn) => {
    const snap = await txn.get(ref);
    const stored = snap.exists ? (snap.data() ?? {}) : {};
    const sent: string[] = Array.isArray(stored.noticesSent) ? stored.noticesSent : [];
    const wasClosed = CLOSED_STATUSES.has(stored.status);
    // A late redelivery of an earlier event must not reopen a closed dispute,
    // nor tell the house about a stage that is over.
    const keepClosed = wasClosed && !CLOSED_STATUSES.has(dispute.status);
    const closingNow = CLOSED_STATUSES.has(dispute.status) && !stored.closedAt && !keepClosed;
    const claims: Record<string, unknown> =
      stored.noticeClaims && typeof stored.noticeClaims === 'object' ? stored.noticeClaims : {};
    const nowMs = Date.now();
    // A stage due but blocked by a live claim (its own, or an achFinal in
    // flight, which would rule out a later 'lost') is held: the event fails
    // and its retry sees how that claim ended, so nothing is lost if it
    // fails.
    const inFlight = Object.keys(claims).filter((k) => claimIsLive(claims[k], nowMs));
    const owed =
      stage !== null && noticeDue(stage, sent) && (!wasClosed || CLOSING_STAGES.has(stage));
    const held =
      owed &&
      stage !== null &&
      (inFlight.includes(stage) || !noticeDue(stage, [...sent, ...inFlight]));
    const due = owed && !held;
    const state: NoticeState = due ? 'due' : held ? 'held' : 'notDue';
    const nextEvidence = evidenceStateFor(
      stored.evidenceState,
      stored.status,
      dispute.status,
      payment.method,
      payment.isRent,
    );

    txn.set(
      ref,
      {
        disputeId: dispute.id,
        chargeId: payment.chargeId,
        paymentIntentId: payment.paymentIntentId,
        houseId: payment.houseId,
        amountCents: dispute.amount,
        currency: dispute.currency,
        reason: dispute.reason,
        method: payment.method,
        takenCents: payment.takenCents,
        // The evidence job sends nothing for a record without isRent: true
        // (disputes/evidenceSubmit.ts), whatever its evidenceState says.
        isRent: payment.isRent,
        dueBy:
          typeof dueBy === 'number' ? admin.firestore.Timestamp.fromMillis(dueBy * 1000) : null,
        status: keepClosed ? stored.status : dispute.status,
        // Whether Regroup answers it, and whether an escalation reopens it
        // (disputes/evidenceState.ts; the hourly evidence job reads it).
        evidenceState: nextEvidence,
        // A dispute that becomes pending (new, or an answered inquiry
        // reopened), or a pending inquiry that escalates, gets a fresh
        // evidence window and fresh staging.
        ...(opensNewWindow(stored.evidenceState, stored.status, nextEvidence, dispute.status)
          ? { evidenceWindowStartAt: now, evidenceStagedAt: null }
          : {}),
        updatedAt: now,
        ...(snap.exists ? {} : { createdAt: now, noticesSent: [] }),
        ...(closingNow ? { closedAt: now } : {}),
        ...(due && stage ? { noticeClaims: { ...claims, [stage]: nowMs } } : {}),
      },
      { merge: true },
    );
    if (payment.isRent && payment.paymentIntentId) {
      txn.set(
        db.collection('payments').doc(payment.paymentIntentId),
        { disputed: true, updatedAt: now },
        { merge: true },
      );
    }
    return state;
  });
}

/** Records that the stage's push went out. Call only after it did. */
export async function markNoticeSent(
  db: admin.firestore.Firestore,
  disputeId: string,
  stage: DisputeStage,
): Promise<void> {
  await recordRef(db, disputeId).set(
    { noticesSent: admin.firestore.FieldValue.arrayUnion(stage) },
    { merge: true },
  );
}

/** Gives a claimed stage back after its push was not delivered, so a retry sends it. */
export async function releaseNoticeClaim(
  db: admin.firestore.Firestore,
  disputeId: string,
  stage: DisputeStage,
): Promise<void> {
  await recordRef(db, disputeId).set({ noticeClaims: { [stage]: null } }, { merge: true });
}
