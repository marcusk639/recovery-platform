/**
 * The audit record of each court compliance export (callable/compliance.ts)
 * and each phone weekly report (callable/weeklyReportExport.ts, marked
 * `kind: 'weeklyReport'`, owner decision 2026-12-15), and each included
 * resident's accounting of disclosures (owner decision 2026-12-12). Both are server-only: firestore.rules has no match for either
 * collection, so every client read and write is denied (resident read access
 * to their own entries is a separate decision).
 *
 * - `complianceExports/{exportId}`: who exported (uid and role), which house
 *   and residents, when, format, period, recipient, purpose, counts.
 * - `complianceDisclosures/{exportId}_{guestId}`: one per included resident
 *   (a whole-house export writes one per resident): the export id, house,
 *   guest, server-stamped disclosure date, recipient, purpose, the
 *   exporter's ROLE (never their uid or name), format, period, and which
 *   data categories went out, with counts. No record contents. Top-level and
 *   keyed by export and guest, so it outlives the guest doc (account deletion
 *   retains it, like complianceExports) and a resident's history is a
 *   single-field `guestId ==` query.
 *
 * Ids, dates, counts, roles, and the recipient and purpose the exporter
 * entered (free text, which may hold whatever they typed, e.g. a case
 * reference). Nothing here is logged. Kept indefinitely: no TTL or cleanup
 * (owner decision 2026-12-08). Written before the export leaves; any failure
 * refuses the export.
 */
import * as admin from 'firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import type { HouseTier } from '../util/houseRoles';

export const COMPLIANCE_EXPORTS = 'complianceExports';
export const COMPLIANCE_DISCLOSURES = 'complianceDisclosures';
/** Firestore's limit on writes per batch. */
const BATCH_LIMIT = 500;

/** A court compliance export (callable/compliance.ts). */
export interface CourtExportAudit {
  houseId: string;
  /** The requested resident (guest id); null for a whole-house export. */
  residentId: string | null;
  /** Every resident (guest id) whose records the export holds. */
  guestIds: string[];
  /** The exporting account, an owner or manager of the house. */
  callerUid: string;
  /** Their live house tier when they exported. */
  callerRole: HouseTier;
  /** Who the export is for and why, as the exporter entered them. */
  recipient: string;
  purpose: string;
  format: 'csv' | 'pdf';
  startDate: string | null;
  endDate: string | null;
  counts: { residents: number; drugTests: number; meetings: number };
  excluded: { drugTests: number; meetings: number };
}

/**
 * The phone's weekly compliance report of one resident
 * (callable/weeklyReportExport.ts, owner decision 2026-12-15). The device
 * builds it from the week's summary, so the record holds the categories the
 * report prints, not counts.
 */
export interface WeeklyReportAudit extends Omit<
  CourtExportAudit,
  'format' | 'counts' | 'excluded'
> {
  kind: 'weeklyReport';
  format: 'pdf';
  categories: readonly string[];
}

export type ComplianceExportAudit = CourtExportAudit | WeeklyReportAudit;

/** What one resident's section of a court export held (counts only). */
export interface CountedDisclosure {
  guestId: string;
  drugTests: number;
  meetings: number;
}

/** A resident's section named by its categories (a weekly report). */
export interface CategorizedDisclosure {
  guestId: string;
  categories: readonly string[];
}

export type ResidentDisclosure = CountedDisclosure | CategorizedDisclosure;

const categoriesOf = (r: CountedDisclosure): string[] => [
  'profile',
  ...(r.drugTests > 0 ? ['drugTests'] : []),
  ...(r.meetings > 0 ? ['meetings'] : []),
];

/** The entry's categories, and its counts when the export counted records. */
const disclosedOf = (r: ResidentDisclosure) =>
  'categories' in r
    ? { categories: [...r.categories] }
    : { categories: categoriesOf(r), counts: { drugTests: r.drugTests, meetings: r.meetings } };

/**
 * Writes every accounting entry, then the export record, in batches of up to
 * 500 writes. Up to 499 residents that is one atomic batch. A larger house
 * takes several: entries first, the export record in the last batch, so an
 * export record never exists without all its entries. If a later batch
 * fails, earlier entries remain with no export record: they name an export
 * that never left (readers treat an entry as valid only when its
 * complianceExports doc exists). Returns the export id. Throws on failure.
 */
export async function recordComplianceExport(
  entry: ComplianceExportAudit,
  residents: readonly ResidentDisclosure[],
): Promise<string> {
  const db = admin.firestore();
  const exportRef = db.collection(COMPLIANCE_EXPORTS).doc();
  // From firebase-admin/firestore: admin.firestore.FieldValue is undefined on
  // the functions emulator, where every export was refused (as #282).
  const now = FieldValue.serverTimestamp();
  type Write = (batch: admin.firestore.WriteBatch) => void;
  const writes: Write[] = residents.map(
    (r) => (batch) =>
      batch.set(db.collection(COMPLIANCE_DISCLOSURES).doc(`${exportRef.id}_${r.guestId}`), {
        exportId: exportRef.id,
        ...('kind' in entry ? { kind: entry.kind } : {}),
        houseId: entry.houseId,
        guestId: r.guestId,
        disclosedAt: now,
        recipient: entry.recipient,
        purpose: entry.purpose,
        exporterRole: entry.callerRole,
        format: entry.format,
        startDate: entry.startDate,
        endDate: entry.endDate,
        ...disclosedOf(r),
      }),
  );
  writes.push((batch) => batch.set(exportRef, { ...entry, createdAt: now }));
  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    writes.slice(i, i + BATCH_LIMIT).forEach((write) => write(batch));
    await batch.commit();
  }
  return exportRef.id;
}
