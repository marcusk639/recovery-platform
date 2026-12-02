/**
 * Builds one dispute's evidence and sends it to Stripe, staged or submitted
 * (`disputes.update`). If Stripe refuses a submission with the staff files
 * (over its size or page limits, say), it is submitted again without them and
 * the files are marked `refused_on_submit`, so a dispute is answered rather
 * than retried to its deadline. Used by evidenceSubmit.ts.
 */
import { logger } from 'firebase-functions';
import { isStripeRefusal } from '../util/stripe';
import { buildDisputeEvidence } from './evidenceMapper';
import {
  gatherEvidence,
  type DisputeEvidenceRecord,
  type EvidenceDeps,
  type StaffFileResult,
} from './evidenceSources';

type Data = Record<string, unknown>;

/** The record fields gathering reads, typed from a stored paymentDisputes doc. */
export const recordOf = (id: string, data: Data): DisputeEvidenceRecord => ({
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

/** An error's Stripe type and code only: never its message, which can carry PII. */
export const errorTag = (err: unknown): string => {
  const e = err as { type?: unknown; code?: unknown } | null;
  return [
    typeof e?.type === 'string' ? e.type : 'Error',
    typeof e?.code === 'string' ? e.code : null,
  ]
    .filter(Boolean)
    .join(':');
};

/**
 * Builds the evidence and sends it, staged or submitted (`bare`: no earlier
 * payments, no staff files). Returns the staff file results to merge into
 * `staffEvidenceFiles`.
 */
export async function sendEvidence(
  deps: EvidenceDeps,
  record: DisputeEvidenceRecord,
  submit: boolean,
  bare = false,
): Promise<Record<string, StaffFileResult>> {
  const { sources, fileUpdates } = await gatherEvidence(deps, record, { bare });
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
