/**
 * Gathers what buildDisputeEvidence needs for one dispute: the disputed
 * payment, the resident's guests doc (the mapper reads only allowlisted
 * fields), their earlier succeeded payments, and the files house money staff
 * attached to this dispute, uploaded to Stripe with purpose dispute_evidence.
 *
 * Staff files are read only from this dispute's own folder,
 * `houses/{houseId}/dispute-evidence/{disputeId}/`, so no other document (a
 * resident's lease in Documents, say) can be sent by naming its path. Each
 * upload's Stripe file id is remembered, so a file is uploaded once. A file
 * Stripe refuses (too big, wrong type) is dropped and marked, rather than
 * blocking the answer; any other error propagates and the caller retries.
 */
import type * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isStripeRefusal } from '../util/stripe';
import type { EvidenceSources, StaffEvidenceKind } from './evidenceMapper';

export interface StaffEvidenceEntry {
  storagePath: string;
  kind: StaffEvidenceKind;
  stripeFileId?: string;
  rejected?: 'outside_folder' | 'stripe_refused';
}

/** The paymentDisputes fields gathering reads. */
export interface DisputeEvidenceRecord {
  disputeId: string;
  houseId: string | null;
  paymentIntentId: string | null;
  amountCents: number;
  staffEvidence: StaffEvidenceEntry[];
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
const PRIOR_PAYMENTS_READ = 60;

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

async function uploadStaffFiles(
  { stripe, storage }: EvidenceDeps,
  record: DisputeEvidenceRecord,
): Promise<StaffEvidenceEntry[]> {
  const out: StaffEvidenceEntry[] = [];
  for (const [index, entry] of record.staffEvidence.entries()) {
    if (entry.rejected || entry.stripeFileId) {
      out.push(entry);
      continue;
    }
    if (!insideFolder(entry.storagePath, record)) {
      logger.warn('dispute_evidence: staff file outside the dispute folder; not sent', {
        disputeId: record.disputeId,
        index,
      });
      out.push({ ...entry, rejected: 'outside_folder' });
      continue;
    }
    const file = await storage.read(entry.storagePath);
    try {
      const uploaded = await stripe.files.create({
        purpose: 'dispute_evidence',
        file: { data: file.data, name: file.name, type: file.contentType },
      });
      out.push({ ...entry, stripeFileId: uploaded.id });
    } catch (err) {
      if (!isStripeRefusal(err)) throw err;
      logger.warn('dispute_evidence: Stripe refused a staff file; answering without it', {
        disputeId: record.disputeId,
        index,
      });
      out.push({ ...entry, rejected: 'stripe_refused' });
    }
  }
  return out;
}

export async function gatherEvidence(
  deps: EvidenceDeps,
  record: DisputeEvidenceRecord,
): Promise<{ sources: EvidenceSources; staffEvidence: StaffEvidenceEntry[] }> {
  const { db } = deps;
  const payment = record.paymentIntentId
    ? ((await db.collection('payments').doc(record.paymentIntentId).get()).data() ?? null)
    : null;
  const guestId = typeof payment?.guestId === 'string' && payment.guestId ? payment.guestId : null;
  const guest = guestId
    ? ((await db.collection('guests').doc(guestId).get()).data() ?? null)
    : null;

  const prior = guestId
    ? (
        await db
          .collection('payments')
          .where('guestId', '==', guestId)
          .where('status', '==', 'succeeded')
          .limit(PRIOR_PAYMENTS_READ)
          .get()
      ).docs
        .filter((doc) => doc.id !== record.paymentIntentId)
        .map((doc) => ({ at: dateOf(doc.data().createdAt), amountCents: cents(doc.data().amount) }))
        .filter((p): p is { at: Date; amountCents: number } => p.at !== null && p.amountCents > 0)
    : [];

  const staffEvidence = await uploadStaffFiles(deps, record);
  return {
    sources: {
      disputedAmountCents: record.amountCents,
      disputedPaymentAt: dateOf(payment?.createdAt),
      guest,
      priorPayments: prior,
      refundedCents: cents(payment?.refundedAmountCents),
      staffFiles: staffEvidence
        .filter(
          (e): e is StaffEvidenceEntry & { stripeFileId: string } =>
            !!e.stripeFileId && !e.rejected,
        )
        .map((e) => ({ kind: e.kind, stripeFileId: e.stripeFileId })),
    },
    staffEvidence,
  };
}
