/**
 * The rules for files house money staff attach to a rent dispute (disputes PR
 * 3b), shared by the callables in callable/paymentDisputeEvidence.ts, and the
 * summary of a dispute the Payment Dashboard shows them.
 *
 * Limits, from how the answer is built and what Stripe takes:
 * - One file per kind: the answer puts each kind in its own Stripe evidence
 *   field, which holds one file (evidenceMapper.ts FILE_FIELD), so a second
 *   lease would never reach the issuer. Three kinds, so three files at most.
 * - PDF, JPEG or PNG, together at most 4.5 MB: Stripe's limit on a dispute's
 *   combined evidence files (https://docs.stripe.com/disputes/responding).
 *   The Storage rules cap each file at the same size.
 *
 * Pure: no Firestore, Storage or Stripe here.
 */
import type { StaffEvidenceKind } from './evidenceMapper';
import { fileKey, type StaffFileResult } from './evidenceSources';
import { SUBMIT_AFTER_OPEN_MS, SUBMIT_BEFORE_DUE_MS } from './evidenceSubmit';

export const STAFF_EVIDENCE_KINDS: readonly StaffEvidenceKind[] = [
  'lease',
  'communication',
  'other',
];
export const STAFF_EVIDENCE_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
];
/** Stripe's limit on a dispute's evidence files together (decimal MB, the stricter reading). */
export const MAX_STAFF_EVIDENCE_BYTES = 4_500_000;
export const MAX_STAFF_FILES = STAFF_EVIDENCE_KINDS.length;
/**
 * Files stop being taken this long before the job may submit, so a file is
 * never attached while a run is submitting the answer without it (the run
 * reads the record when it claims it, evidenceSubmit.ts claim).
 */
export const ANSWER_MARGIN_MS = 5 * 60 * 1000;

/** The extension a stored file must carry for its type. */
export const EXTENSION_FOR_TYPE: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

/** The name the app gives a file: `{kind}-{random id}.{ext}` (never the staff's own name). */
export function isEvidenceFileName(name: string, kind: string, contentType: string): boolean {
  const ext = EXTENSION_FOR_TYPE[contentType];
  return !!ext && new RegExp(`^${kind}-[A-Za-z0-9]{1,64}\\.${ext}$`).test(name);
}

/** Statuses after which a dispute is decided (paymentDisputeRecord.ts CLOSED_STATUSES). */
const DECIDED = new Set(['won', 'lost', 'warning_closed', 'prevented']);

type Data = Record<string, unknown>;

/** A dispute staff may still attach to: rent, awaiting Regroup's answer, not decided. */
export function awaitsStaffEvidence(record: Data): boolean {
  return (
    record.isRent === true &&
    record.evidenceState === 'pending' &&
    !(typeof record.status === 'string' && DECIDED.has(record.status))
  );
}

/**
 * Whether staff may still add a file: the dispute awaits evidence and the job
 * won't submit for at least ANSWER_MARGIN_MS. No known answer time means the
 * job treats it as due now (evidenceSubmit.ts), so no.
 */
export function acceptsStaffFiles(record: Data, nowMs: number): boolean {
  const answerAt = answerAtMs(record);
  return awaitsStaffEvidence(record) && answerAt !== null && nowMs < answerAt - ANSWER_MARGIN_MS;
}

interface StoredEntry {
  storagePath: string;
  kind: StaffEvidenceKind;
  sizeBytes: number;
}

/** The well-formed entries of `staffEvidence` (as evidenceSources.ts reads them), with sizes. */
export function storedEntries(record: Data): StoredEntry[] {
  const raw = Array.isArray(record.staffEvidence) ? record.staffEvidence : [];
  return raw.flatMap((e: unknown) => {
    const entry = (e ?? {}) as Data;
    if (typeof entry.storagePath !== 'string') return [];
    if (!STAFF_EVIDENCE_KINDS.includes(entry.kind as StaffEvidenceKind)) return [];
    const size = typeof entry.sizeBytes === 'number' && entry.sizeBytes > 0 ? entry.sizeBytes : 0;
    return [
      { storagePath: entry.storagePath, kind: entry.kind as StaffEvidenceKind, sizeBytes: size },
    ];
  });
}

const millis = (value: unknown): number | null => {
  const toMillis = (value as { toMillis?: () => number } | null)?.toMillis;
  return typeof toMillis === 'function' ? toMillis.call(value) : null;
};

/**
 * When the evidence job will submit the answer (evidenceSubmit.ts): 72 hours
 * before the deadline, or 5 days after the evidence window opened, whichever
 * comes first. A file attached after that is not sent.
 */
export function answerAtMs(record: Data): number | null {
  const dueBy = millis(record.dueBy);
  const opened = millis(record.evidenceWindowStartAt) ?? millis(record.createdAt);
  const times = [
    dueBy === null ? null : dueBy - SUBMIT_BEFORE_DUE_MS,
    opened === null ? null : opened + SUBMIT_AFTER_OPEN_MS,
  ].filter((t): t is number => t !== null);
  return times.length > 0 ? Math.min(...times) : null;
}

export type AttachedStatus = 'waiting' | 'uploaded' | 'notSent';

export interface DisputeEvidenceSummary {
  disputeId: string;
  /** The rent payment's id (its PaymentIntent id), as the dashboard lists it. */
  paymentId: string | null;
  amountCents: number;
  dueByMs: number | null;
  answerAtMs: number | null;
  attached: Array<{ kind: StaffEvidenceKind; status: AttachedStatus }>;
  /** Kinds not yet attached, in the order the app offers them; none once files are no longer taken. */
  openKinds: StaffEvidenceKind[];
  remainingBytes: number;
}

/**
 * What the dashboard shows staff about one dispute: amount, deadline, when
 * Regroup answers, and what became of each file (kinds and states only:
 * never a file name, a path, or anything about the resident).
 */
export function summarize(disputeId: string, record: Data, nowMs: number): DisputeEvidenceSummary {
  const entries = storedEntries(record);
  const files = (record.staffEvidenceFiles ?? {}) as Record<string, StaffFileResult | undefined>;
  const used = new Set(entries.map((e) => e.kind));
  const total = entries.reduce((sum, e) => sum + e.sizeBytes, 0);
  return {
    disputeId,
    paymentId: typeof record.paymentIntentId === 'string' ? record.paymentIntentId : null,
    amountCents: typeof record.amountCents === 'number' ? record.amountCents : 0,
    dueByMs: millis(record.dueBy),
    answerAtMs: answerAtMs(record),
    attached: entries.map((e) => {
      const result = files[fileKey(e.storagePath)];
      const status: AttachedStatus = !result
        ? 'waiting'
        : 'stripeFileId' in result
          ? 'uploaded'
          : 'notSent';
      return { kind: e.kind, status };
    }),
    openKinds: acceptsStaffFiles(record, nowMs)
      ? STAFF_EVIDENCE_KINDS.filter((k) => !used.has(k))
      : [],
    remainingBytes: Math.max(0, MAX_STAFF_EVIDENCE_BYTES - total),
  };
}
