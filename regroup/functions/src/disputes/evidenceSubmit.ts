/**
 * Stages and submits the evidence for rent disputes Regroup answers
 * (`paymentDisputes/{id}.evidenceState == 'pending'`, evidenceState.ts).
 *
 * - Staging (`disputes.update({ evidence, submit: false })`) happens when the
 *   dispute is recorded (best effort, from the webhook) and on the hourly run
 *   if that missed. Staged evidence is visible in the Dashboard.
 * - Submitting (`submit: true`) happens on the hourly run once the dispute is
 *   due: its deadline 72 hours away or less, or 5 days after its evidence
 *   window opened (`evidenceWindowStartAt`, reset when an inquiry escalates),
 *   so house money staff have time to attach a file first.
 * - Only a record marked rent (`isRent: true`) is ever sent anything; a
 *   pending one that isn't is set to manual (claim below).
 * - Each run takes the most urgent pending disputes first (by `dueBy`), claims
 *   one (`evidenceClaimedAt`, 15 minutes, in a transaction that re-reads it),
 *   and re-reads the dispute from Stripe: one Stripe no longer awaits (answered
 *   in the Dashboard, or decided) is marked closed and never sent anything.
 * - If Stripe refuses the submission with the staff files (over its size or
 *   page limits, say), it is submitted again without them and the files are
 *   marked, so a dispute is answered rather than retried to its deadline.
 * - Any other error leaves the record pending, with `evidenceAttempts` and
 *   `evidenceLastError` (type and code only), for the next run.
 */
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { isStripeRefusal } from '../util/stripe';
import { buildDisputeEvidence } from './evidenceMapper';
import { AWAITING_RESPONSE } from './evidenceState';
import {
  gatherEvidence,
  type DisputeEvidenceRecord,
  type EvidenceDeps,
  type StaffFileResult,
} from './evidenceSources';

const HOUR_MS = 3600 * 1000;
/** Submit when the deadline is this close... */
export const SUBMIT_BEFORE_DUE_MS = 72 * HOUR_MS;
/** ...or once the evidence window has been open this long. */
export const SUBMIT_AFTER_OPEN_MS = 5 * 24 * HOUR_MS;
/** How long one run's claim on a dispute holds. */
export const EVIDENCE_CLAIM_MS = 15 * 60 * 1000;
/** Disputes looked at per run, most urgent first. */
const BATCH = 100;

type Data = Record<string, unknown>;

const millis = (value: unknown): number | null => {
  const toMillis = (value as { toMillis?: () => number } | null)?.toMillis;
  return typeof toMillis === 'function' ? toMillis.call(value) : null;
};

const recordOf = (id: string, data: Data): DisputeEvidenceRecord => ({
  disputeId: id,
  houseId: typeof data.houseId === 'string' ? data.houseId : null,
  paymentIntentId: typeof data.paymentIntentId === 'string' ? data.paymentIntentId : null,
  amountCents: typeof data.amountCents === 'number' ? data.amountCents : 0,
  staffEvidence: Array.isArray(data.staffEvidence) ? (data.staffEvidence as unknown[]) : [],
  staffEvidenceFiles:
    data.staffEvidenceFiles && typeof data.staffEvidenceFiles === 'object'
      ? (data.staffEvidenceFiles as Record<string, StaffFileResult>)
      : {},
});

export const errorTag = (err: unknown): string => {
  const e = err as { type?: unknown; code?: unknown } | null;
  return [
    typeof e?.type === 'string' ? e.type : 'Error',
    typeof e?.code === 'string' ? e.code : null,
  ]
    .filter(Boolean)
    .join(':');
};

const disputeRef = (deps: EvidenceDeps, id: string) =>
  deps.db.collection('paymentDisputes').doc(id);

/**
 * Builds the evidence and sends it, staged or submitted. Returns the staff
 * file results to merge into `staffEvidenceFiles`.
 */
async function sendEvidence(
  deps: EvidenceDeps,
  record: DisputeEvidenceRecord,
  submit: boolean,
): Promise<Record<string, StaffFileResult>> {
  const { sources, fileUpdates } = await gatherEvidence(deps, record);
  try {
    await deps.stripe.disputes.update(record.disputeId, {
      evidence: buildDisputeEvidence(sources),
      submit,
    });
    return fileUpdates;
  } catch (err) {
    if (!submit || sources.staffFiles.length === 0 || !isStripeRefusal(err)) throw err;
    logger.warn('dispute_evidence: Stripe refused the files; submitting without them', {
      disputeId: record.disputeId,
      error: errorTag(err),
    });
    await deps.stripe.disputes.update(record.disputeId, {
      evidence: buildDisputeEvidence({ ...sources, staffFiles: [] }),
      submit,
    });
    const refused = Object.fromEntries(
      Object.entries({ ...record.staffEvidenceFiles, ...fileUpdates })
        .filter(([, r]) => 'stripeFileId' in r)
        .map(([key]): [string, StaffFileResult] => [key, { rejected: 'refused_on_submit' }]),
    );
    return { ...fileUpdates, ...refused };
  }
}

/** Stages the evidence for a pending, unstaged dispute. Called from the webhook; the caller catches. */
export async function stageDisputeEvidence(
  deps: EvidenceDeps,
  disputeId: string,
): Promise<'staged' | 'skipped'> {
  const ref = disputeRef(deps, disputeId);
  const snap = await ref.get();
  const data = snap.data();
  if (
    !snap.exists ||
    !data ||
    data.evidenceState !== 'pending' ||
    data.isRent !== true ||
    data.evidenceStagedAt
  ) {
    return 'skipped';
  }
  const fileUpdates = await sendEvidence(deps, recordOf(disputeId, data), false);
  await ref.set(
    {
      evidenceStagedAt: admin.firestore.FieldValue.serverTimestamp(),
      staffEvidenceFiles: fileUpdates,
    },
    { merge: true },
  );
  return 'staged';
}

/**
 * Takes the record's claim and returns its current data, unless it's not
 * pending or held. A pending record not marked as rent (`isRent: true`, from
 * the webhook) is never answered: it is set to manual and nothing is sent, so
 * no state bug can send the rent ledger for an operator's subscription invoice.
 */
async function claim(deps: EvidenceDeps, id: string, nowMs: number): Promise<Data | null> {
  const ref = disputeRef(deps, id);
  return deps.db.runTransaction(async (txn) => {
    const data = (await txn.get(ref)).data();
    if (!data || data.evidenceState !== 'pending') return null;
    if (data.isRent !== true) {
      logger.warn('dispute_evidence: pending dispute not marked rent; set to manual', {
        disputeId: id,
      });
      txn.set(ref, { evidenceState: 'manual', evidenceClaimedAt: null }, { merge: true });
      return null;
    }
    const held = typeof data.evidenceClaimedAt === 'number' ? data.evidenceClaimedAt : 0;
    if (nowMs - held < EVIDENCE_CLAIM_MS) return null;
    txn.set(ref, { evidenceClaimedAt: nowMs }, { merge: true });
    return data;
  });
}

type Outcome = 'submitted' | 'staged' | 'waiting' | 'closed' | 'busy';

async function handleOne(deps: EvidenceDeps, id: string, nowMs: number): Promise<Outcome> {
  const data = await claim(deps, id, nowMs);
  if (!data) return 'busy';
  const ref = disputeRef(deps, id);
  const record = recordOf(id, data);
  const now = admin.firestore.FieldValue.serverTimestamp();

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

  const dueBy = millis(data.dueBy);
  const opened = millis(data.evidenceWindowStartAt) ?? millis(data.createdAt);
  const due =
    (dueBy !== null && dueBy - nowMs <= SUBMIT_BEFORE_DUE_MS) ||
    (opened !== null && nowMs - opened >= SUBMIT_AFTER_OPEN_MS) ||
    (dueBy === null && opened === null);

  if (!due) {
    if (data.evidenceStagedAt) {
      await ref.set({ evidenceClaimedAt: null }, { merge: true });
      return 'waiting';
    }
    const fileUpdates = await sendEvidence(deps, record, false);
    await ref.set(
      { evidenceStagedAt: now, staffEvidenceFiles: fileUpdates, evidenceClaimedAt: null },
      { merge: true },
    );
    return 'staged';
  }

  const fileUpdates = await sendEvidence(deps, record, true);
  await ref.set(
    {
      evidenceState: 'submitted',
      evidenceSubmittedAt: now,
      evidenceSubmittedStatus: current.status,
      staffEvidenceFiles: fileUpdates,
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
  // Most urgent first: needs the (evidenceState, dueBy) index in
  // mobile/firebase/firestore.indexes.json.
  const pending = await deps.db
    .collection('paymentDisputes')
    .where('evidenceState', '==', 'pending')
    .orderBy('dueBy', 'asc')
    .limit(BATCH)
    .get();
  for (const doc of pending.docs) {
    try {
      const outcome = await handleOne(deps, doc.id, nowMs);
      if (outcome === 'submitted' || outcome === 'staged' || outcome === 'closed')
        result[outcome] += 1;
    } catch (err) {
      result.failed += 1;
      const tag = errorTag(err);
      logger.error('dispute_evidence.failed', { disputeId: doc.id, error: tag });
      await disputeRef(deps, doc.id).set(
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
