/**
 * Evidence for a rent dispute, from the Payment Dashboard (disputes PR 3b):
 * house money staff (owner or manager) attach a lease, messages with the
 * resident or another document, which Regroup sends to the card issuer with
 * its answer. The server checks everything again.
 *
 * Two steps: upload the file into the dispute's own Storage folder
 * (`houses/{houseId}/dispute-evidence/{disputeId}/`, storage.rules section
 * 9: money staff only, PDF/JPEG/PNG, 4.5 MB, no overwrite), then call
 * attachPaymentDisputeEvidence, which lists it on the dispute. The stored
 * name is the kind and a random id, never what the file was called.
 * listPaymentDisputeEvidence reads the house's disputes still awaiting an
 * answer (the records are server-only).
 */
import { collection, doc } from '@react-native-firebase/firestore';
import { httpsCallable } from '@react-native-firebase/functions';
import { getStorage, putFile, ref } from '@react-native-firebase/storage';
import { firestore, functions } from '../../firebase-setup';

export type EvidenceKind = 'lease' | 'communication' | 'other';
export type EvidenceFileStatus = 'waiting' | 'uploaded' | 'notSent';

export interface DisputeEvidence {
  disputeId: string;
  /** The disputed rent payment's id, as the dashboard lists it. */
  paymentId: string | null;
  amountCents: number;
  dueByMs: number | null;
  /** When Regroup sends its answer; files attached later aren't sent. */
  answerAtMs: number | null;
  attached: Array<{ kind: EvidenceKind; status: EvidenceFileStatus }>;
  openKinds: EvidenceKind[];
  remainingBytes: number;
}

export const EVIDENCE_KIND_LABELS: Record<EvidenceKind, string> = {
  lease: 'Lease or house agreement',
  communication: 'Messages with the resident',
  other: 'Other document',
};

export const EVIDENCE_STATUS_LABELS: Record<EvidenceFileStatus, string> = {
  waiting: 'Will be sent with the answer',
  uploaded: 'Sent to Stripe',
  notSent: "Not sent: Stripe couldn't take this file",
};

const EXTENSIONS: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};
/** Stripe's limit on a dispute's evidence files together (storage.rules caps each file). */
export const MAX_EVIDENCE_BYTES = 4_500_000;

/** Server-only records; the app only borrows the collection's auto-ids. */
const paymentDisputesCollection = collection(firestore, 'paymentDisputes');

const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;

/** Why this picked file can't be attached, in the user's words; null when it can. */
export function evidenceFileProblem(
  file: { type?: string | null; size?: number | null },
  remainingBytes: number,
): string | null {
  if (!file.type || !EXTENSIONS[file.type]) return 'Choose a PDF, JPEG or PNG file.';
  const size = typeof file.size === 'number' ? file.size : null;
  const room = Math.min(remainingBytes, MAX_EVIDENCE_BYTES);
  if (size !== null && size > room) {
    return `This file is ${megabytes(size)}. The files together can be at most 4.5 MB, so ${megabytes(room)} is left.`;
  }
  return null;
}

/** Where a new file for this dispute goes: its kind and a random id, never its own name. */
export function evidenceStoragePath(
  houseId: string,
  disputeId: string,
  kind: EvidenceKind,
  mimeType: string,
): string {
  const id = doc(paymentDisputesCollection).id;
  return `houses/${houseId}/dispute-evidence/${disputeId}/${kind}-${id}.${EXTENSIONS[mimeType]}`;
}

export async function listDisputeEvidence(houseId: string): Promise<DisputeEvidence[]> {
  const result = await httpsCallable(functions, 'listPaymentDisputeEvidence')({ houseId });
  return ((result.data as { disputes?: DisputeEvidence[] }).disputes ?? []) as DisputeEvidence[];
}

/** Uploads the file into the dispute's folder, then attaches it. */
export async function addDisputeEvidence(params: {
  houseId: string;
  disputeId: string;
  kind: EvidenceKind;
  localPath: string;
  mimeType: string;
}): Promise<{ added: boolean; dispute: DisputeEvidence }> {
  const storagePath = evidenceStoragePath(
    params.houseId,
    params.disputeId,
    params.kind,
    params.mimeType,
  );
  await putFile(ref(getStorage(), storagePath), params.localPath, {
    contentType: params.mimeType,
    cacheControl: 'private, max-age=0',
  });
  const result = await httpsCallable(
    functions,
    'attachPaymentDisputeEvidence',
  )({ disputeId: params.disputeId, storagePath, kind: params.kind });
  return result.data as { added: boolean; dispute: DisputeEvidence };
}

export const EVIDENCE_FAILED_MESSAGE = "Couldn't add the file. Please try again.";

/**
 * What a failed upload or attach tells the user. The server's refusals carry
 * messages written for the user; a Storage refusal means the dispute no longer
 * takes files (or the file broke a rule the app checked already); anything
 * else gets a generic message.
 */
export function evidenceErrorMessage(error: unknown): string {
  const err = (error ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof err.code === 'string' ? err.code.replace(/^functions\//, '') : '';
  if (code === 'storage/unauthorized') {
    return "This file couldn't be uploaded. The dispute may already have been answered: pull to refresh.";
  }
  const message =
    typeof err.message === 'string' ? err.message.replace(/^\[[^\]]+\]\s*/, '').trim() : '';
  const userFacing = ['failed-precondition', 'invalid-argument', 'not-found', 'permission-denied'];
  return userFacing.includes(code) && message ? message : EVIDENCE_FAILED_MESSAGE;
}
