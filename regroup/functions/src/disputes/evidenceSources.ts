/**
 * Gathers what buildDisputeEvidence needs for one dispute: the disputed
 * payment, the resident's guests doc (the mapper reads only allowlisted
 * fields), their earlier succeeded payments, and the files house money staff
 * attached to this dispute, uploaded to Stripe with purpose dispute_evidence.
 *
 * Staff files are read only from this dispute's own folder,
 * `houses/{houseId}/dispute-evidence/{disputeId}/`, so no other document (a
 * resident's lease in Documents, say) can be sent by naming its path, and a
 * malformed entry is skipped. `staffEvidence` (the list staff append to, PR
 * 3b) is only read here; what happened to each file is kept apart, in the
 * `staffEvidenceFiles` map keyed by fileKey(path), which callers merge, so an
 * entry appended meanwhile is never overwritten. A file is uploaded once. A
 * file Stripe refuses (too big, wrong type) is dropped and marked, rather than
 * blocking the answer; any other error propagates and the caller retries.
 */
import type * as admin from 'firebase-admin';
import { createHash } from 'crypto';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isStripeRefusal } from '../util/stripe';
import type { EvidenceSources, StaffEvidenceKind } from './evidenceMapper';

export interface StaffEvidenceEntry {
  storagePath: string;
  kind: StaffEvidenceKind;
}

/** What became of one staff file: uploaded, or why it was left out. */
export type StaffFileResult =
  | { stripeFileId: string }
  | { rejected: 'outside_folder' | 'stripe_refused' | 'refused_on_submit' };

/** The key of a staff file in `staffEvidenceFiles` (a path can't be a field name). */
export const fileKey = (storagePath: string): string =>
  createHash('sha256').update(storagePath).digest('hex').slice(0, 24);

const KINDS: ReadonlySet<string> = new Set(['lease', 'communication', 'other']);

/** The paymentDisputes fields gathering reads. */
export interface DisputeEvidenceRecord {
  disputeId: string;
  houseId: string | null;
  paymentIntentId: string | null;
  amountCents: number;
  /** Raw entries as stored; malformed ones are skipped. */
  staffEvidence: unknown[];
  staffEvidenceFiles: Record<string, StaffFileResult>;
}

export interface StorageReader {
  read(path: string): Promise<{ data: Buffer; contentType: string; name: string }>;
}

export interface EvidenceDeps {
  db: admin.firestore.Firestore;
  stripe: Stripe;
  storage: StorageReader;
}

/** How many earlier payments are read for the ledger. */
const PRIOR_PAYMENTS_READ = 200;

const dateOf = (value: unknown): Date | null => {
  const toDate = (value as { toDate?: () => Date } | null)?.toDate;
  return typeof toDate === 'function' ? toDate.call(value) : null;
};
const cents = (value: unknown): number => (typeof value === 'number' && value > 0 ? value : 0);

/** The only folder a dispute's staff files may come from. */
export const staffEvidenceFolder = (houseId: string, disputeId: string): string =>
  `houses/${houseId}/dispute-evidence/${disputeId}/`;

function insideFolder(path: string, record: DisputeEvidenceRecord): boolean {
  if (!record.houseId) return false;
  const folder = staffEvidenceFolder(record.houseId, record.disputeId);
  const rest = path.slice(folder.length);
  return path.startsWith(folder) && rest !== '' && !rest.includes('/') && rest !== '..';
}

const isEntry = (e: unknown): e is StaffEvidenceEntry =>
  typeof e === 'object' &&
  e !== null &&
  typeof (e as StaffEvidenceEntry).storagePath === 'string' &&
  typeof (e as StaffEvidenceEntry).kind === 'string' &&
  KINDS.has((e as StaffEvidenceEntry).kind);

/** Uploads the staff files not yet handled; returns the new results by fileKey. */
async function uploadStaffFiles(
  { stripe, storage }: EvidenceDeps,
  record: DisputeEvidenceRecord,
): Promise<{
  files: Array<{ kind: StaffEvidenceKind; key: string }>;
  updates: Record<string, StaffFileResult>;
}> {
  const files: Array<{ kind: StaffEvidenceKind; key: string }> = [];
  const updates: Record<string, StaffFileResult> = {};
  for (const [index, entry] of record.staffEvidence.entries()) {
    if (!isEntry(entry)) {
      logger.warn('dispute_evidence: malformed staff file entry; skipped', {
        disputeId: record.disputeId,
        index,
      });
      continue;
    }
    const key = fileKey(entry.storagePath);
    files.push({ kind: entry.kind, key });
    if (record.staffEvidenceFiles[key] || updates[key]) continue;
    if (!insideFolder(entry.storagePath, record)) {
      logger.warn('dispute_evidence: staff file outside the dispute folder; not sent', {
        disputeId: record.disputeId,
        index,
      });
      updates[key] = { rejected: 'outside_folder' };
      continue;
    }
    const file = await storage.read(entry.storagePath);
    try {
      const uploaded = await stripe.files.create({
        purpose: 'dispute_evidence',
        file: { data: file.data, name: file.name, type: file.contentType },
      });
      updates[key] = { stripeFileId: uploaded.id };
    } catch (err) {
      if (!isStripeRefusal(err)) throw err;
      logger.warn('dispute_evidence: Stripe refused a staff file; answering without it', {
        disputeId: record.disputeId,
        index,
      });
      updates[key] = { rejected: 'stripe_refused' };
    }
  }
  return { files, updates };
}

export async function gatherEvidence(
  deps: EvidenceDeps,
  record: DisputeEvidenceRecord,
): Promise<{ sources: EvidenceSources; fileUpdates: Record<string, StaffFileResult> }> {
  const { db } = deps;
  const payment = record.paymentIntentId
    ? ((await db.collection('payments').doc(record.paymentIntentId).get()).data() ?? null)
    : null;
  const guestId = typeof payment?.guestId === 'string' && payment.guestId ? payment.guestId : null;
  const guest = guestId
    ? ((await db.collection('guests').doc(guestId).get()).data() ?? null)
    : null;

  // One query on guestId (no composite index); the rest in memory. Only
  // payments that went through without dispute or refund are cited.
  const prior = guestId
    ? (
        await db
          .collection('payments')
          .where('guestId', '==', guestId)
          .limit(PRIOR_PAYMENTS_READ)
          .get()
      ).docs
        .filter((doc) => doc.id !== record.paymentIntentId)
        .map((doc) => doc.data())
        .filter(
          (d) =>
            d.status === 'succeeded' && d.disputed !== true && !(cents(d.refundedAmountCents) > 0),
        )
        .map((d) => ({ at: dateOf(d.createdAt), amountCents: cents(d.amount) }))
        .filter((p): p is { at: Date; amountCents: number } => p.at !== null && p.amountCents > 0)
    : [];

  const { files, updates } = await uploadStaffFiles(deps, record);
  const results = { ...record.staffEvidenceFiles, ...updates };
  return {
    sources: {
      disputedAmountCents: record.amountCents,
      disputedPaymentAt: dateOf(payment?.createdAt),
      guest,
      priorPayments: prior,
      refundedCents: cents(payment?.refundedAmountCents),
      staffFiles: files.flatMap(({ kind, key }) => {
        const result = results[key];
        return result && 'stripeFileId' in result
          ? [{ kind, stripeFileId: result.stripeFileId }]
          : [];
      }),
    },
    fileUpdates: updates,
  };
}
