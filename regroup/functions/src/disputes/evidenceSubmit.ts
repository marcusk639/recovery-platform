/**
 * Stages and submits the evidence for rent disputes Regroup answers
 * (`paymentDisputes/{id}.evidenceState == 'pending'`, evidenceState.ts).
 *
 * - Staging (`disputes.update({ evidence, submit: false })`) happens when the
 *   dispute is recorded (best effort, from the webhook) and again on the
 *   hourly run if that failed. Staged evidence is visible in the Dashboard.
 * - Submitting (`submit: true`) happens on the hourly run once the dispute is
 *   due: its deadline 72 hours away or less, or 5 days after it was
 *   recorded, so house money staff have time to attach a file first.
 * - Before submitting, the dispute is re-read from Stripe. One not waiting for
 *   an answer (answered in the Dashboard, or decided) is marked closed and
 *   never submitted. A per-record claim (`evidenceClaimedAt`, 15 minutes)
 *   keeps two runs from working on one dispute.
 * - A Stripe error leaves the record pending, with `evidenceAttempts` and
 *   `evidenceLastError` (type and code only), for the next run.
 */
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { buildDisputeEvidence } from './evidenceMapper';
import { AWAITING_RESPONSE } from './evidenceState';
import {
  gatherEvidence,
  type DisputeEvidenceRecord,
  type EvidenceDeps,
  type StaffEvidenceEntry,
} from './evidenceSources';

const HOUR_MS = 3600 * 1000;
/** Submit when the deadline is this close... */
export const SUBMIT_BEFORE_DUE_MS = 72 * HOUR_MS;
/** ...or once the dispute has been recorded this long. */
export const SUBMIT_AFTER_RECORDED_MS = 5 * 24 * HOUR_MS;
/** How long one run's claim on a dispute holds. */
export const EVIDENCE_CLAIM_MS = 15 * 60 * 1000;
/** Disputes looked at per run. */
const BATCH = 100;

const millis = (value: unknown): number | null => {
  const toMillis = (value as { toMillis?: () => number } | null)?.toMillis;
  return typeof toMillis === 'function' ? toMillis.call(value) : null;
};

const recordOf = (id: string, data: Record<string, unknown>): DisputeEvidenceRecord => ({
  disputeId: id,
  houseId: typeof data.houseId === 'string' ? data.houseId : null,
  paymentIntentId: typeof data.paymentIntentId === 'string' ? data.paymentIntentId : null,
  amountCents: typeof data.amountCents === 'number' ? data.amountCents : 0,
  staffEvidence: Array.isArray(data.staffEvidence)
    ? (data.staffEvidence as StaffEvidenceEntry[])
    : [],
});

const errorTag = (err: unknown): string => {
  const e = err as { type?: unknown; code?: unknown } | null;
  return [
    typeof e?.type === 'string' ? e.type : 'Error',
    typeof e?.code === 'string' ? e.code : null,
  ]
    .filter(Boolean)
    .join(':');
};

/** Builds the evidence and sends it to Stripe, staged or submitted. */
async function sendEvidence(
  deps: EvidenceDeps,
  record: DisputeEvidenceRecord,
  submit: boolean,
): Promise<StaffEvidenceEntry[]> {
  const { sources, staffEvidence } = await gatherEvidence(deps, record);
  await deps.stripe.disputes.update(record.disputeId, {
    evidence: buildDisputeEvidence(sources),
    submit,
  });
  return staffEvidence;
}

/** Stages the evidence for a pending dispute. Called from the webhook; the caller catches. */
export async function stageDisputeEvidence(
  deps: EvidenceDeps,
  disputeId: string,
): Promise<'staged' | 'skipped'> {
  const ref = deps.db.collection('paymentDisputes').doc(disputeId);
  const snap = await ref.get();
  const data = snap.data();
  if (!snap.exists || !data || data.evidenceState !== 'pending' || data.evidenceStagedAt) {
    return 'skipped';
  }
  const staffEvidence = await sendEvidence(deps, recordOf(disputeId, data), false);
  await ref.set(
    { evidenceStagedAt: admin.firestore.FieldValue.serverTimestamp(), staffEvidence },
    { merge: true },
  );
  return 'staged';
}

/** Takes the record's claim, unless another run holds a live one. */
async function claim(deps: EvidenceDeps, disputeId: string, nowMs: number): Promise<boolean> {
  const ref = deps.db.collection('paymentDisputes').doc(disputeId);
  return deps.db.runTransaction(async (txn) => {
    const data = (await txn.get(ref)).data();
    if (!data || data.evidenceState !== 'pending') return false;
    const held = typeof data.evidenceClaimedAt === 'number' ? data.evidenceClaimedAt : 0;
    if (nowMs - held < EVIDENCE_CLAIM_MS) return false;
    txn.set(ref, { evidenceClaimedAt: nowMs }, { merge: true });
    return true;
  });
}

type Outcome = 'submitted' | 'staged' | 'waiting' | 'closed' | 'busy';

async function handleOne(
  deps: EvidenceDeps,
  id: string,
  data: Record<string, unknown>,
  nowMs: number,
): Promise<Outcome> {
  if (!(await claim(deps, id, nowMs))) return 'busy';
  const ref = deps.db.collection('paymentDisputes').doc(id);
  const record = recordOf(id, data);
  const dueBy = millis(data.dueBy);
  const createdAt = millis(data.createdAt);
  const due =
    (dueBy !== null && dueBy - nowMs <= SUBMIT_BEFORE_DUE_MS) ||
    (createdAt !== null && nowMs - createdAt >= SUBMIT_AFTER_RECORDED_MS);
  const now = admin.firestore.FieldValue.serverTimestamp();

  if (!due) {
    if (data.evidenceStagedAt) {
      await ref.set({ evidenceClaimedAt: null }, { merge: true });
      return 'waiting';
    }
    const staffEvidence = await sendEvidence(deps, record, false);
    await ref.set(
      { evidenceStagedAt: now, staffEvidence, evidenceClaimedAt: null },
      { merge: true },
    );
    return 'staged';
  }

  const current = await deps.stripe.disputes.retrieve(id);
  if (!AWAITING_RESPONSE.has(current.status)) {
    await ref.set(
      {
        evidenceState: 'closed',
        evidenceClosedStatus: current.status,
        evidenceSubmissionCount: current.evidence_details?.submission_count ?? null,
        evidenceClaimedAt: null,
      },
      { merge: true },
    );
    return 'closed';
  }
  const staffEvidence = await sendEvidence(deps, record, true);
  await ref.set(
    {
      evidenceState: 'submitted',
      evidenceSubmittedAt: now,
      evidenceSubmittedStatus: current.status,
      staffEvidence,
      evidenceClaimedAt: null,
    },
    { merge: true },
  );
  return 'submitted';
}

export interface EvidenceRunResult {
  submitted: number;
  staged: number;
  closed: number;
  failed: number;
}

export async function submitDueDisputeEvidence(
  deps: EvidenceDeps,
  nowMs: number = Date.now(),
): Promise<EvidenceRunResult> {
  const result: EvidenceRunResult = { submitted: 0, staged: 0, closed: 0, failed: 0 };
  const pending = await deps.db
    .collection('paymentDisputes')
    .where('evidenceState', '==', 'pending')
    .limit(BATCH)
    .get();
  for (const doc of pending.docs) {
    try {
      const outcome = await handleOne(deps, doc.id, doc.data(), nowMs);
      if (outcome === 'submitted' || outcome === 'staged' || outcome === 'closed')
        result[outcome] += 1;
    } catch (err) {
      result.failed += 1;
      const tag = errorTag(err);
      logger.error('dispute_evidence.failed', { disputeId: doc.id, error: tag });
      await deps.db
        .collection('paymentDisputes')
        .doc(doc.id)
        .set(
          {
            evidenceAttempts: admin.firestore.FieldValue.increment(1),
            evidenceLastError: tag,
            evidenceClaimedAt: null,
          },
          { merge: true },
        );
    }
  }
  return result;
}
