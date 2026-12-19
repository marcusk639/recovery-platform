import { httpsCallable } from '@react-native-firebase/functions';
import { functions } from '../../firebase-setup';
import type { Guest } from '../entities/Guest';
import type { WeekStats } from '../entities/WeekSummary';
import type { PhaseRule } from '../entities/Phase';
import { exportWeeklyReportPDF, isPDFExportAvailable } from './reportExport';
import {
  checkWeeklyReportBasis,
  PDF_UNAVAILABLE_MESSAGE,
  type WeeklyReportBasis,
} from './weeklyReportBasis';

/**
 * The phone's weekly compliance report is recorded on the server before it is
 * built (owner decision 2026-12-15): the recordWeeklyReportExport callable
 * (regroup/functions src/callable/weeklyReportExport.ts) checks the caller is
 * the house's owner or a manager and the resident is in the house, writes the
 * audit record and the resident's accounting-of-disclosures entry, and returns
 * the 42 CFR part 2 notice the PDF prints. GuestHome and the operator portal's
 * print view both export through exportRecordedWeeklyReport.
 */

export interface WeeklyReportRecordInput extends WeeklyReportBasis {
  houseId: string;
  guestId: string;
  /** The week's first day, YYYY-MM-DD. */
  weekStart: string;
}

export interface WeeklyReportRecord {
  exportId: string;
  notice: string;
}

/** An Error with a callable-style code, so the UI shows a fixed message for it. */
const coded = (error: Error, code: string) => Object.assign(error, { code });

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code ? code : 'unknown';
};

/**
 * Records the report. Every failure carries a code (the callable's, or
 * `unknown` for one without), so weeklyReportErrorMessage never shows a
 * network or server error's own text.
 */
export async function recordWeeklyReportExport(
  input: WeeklyReportRecordInput,
): Promise<WeeklyReportRecord> {
  let data: unknown;
  try {
    data = (await httpsCallable(functions, 'recordWeeklyReportExport')(input)).data;
  } catch (error) {
    throw coded(new Error('The weekly report was not recorded'), codeOf(error));
  }
  const { exportId, notice } = (data ?? {}) as Partial<WeeklyReportRecord>;
  if (typeof exportId !== 'string' || !exportId || typeof notice !== 'string' || !notice) {
    throw coded(new Error('The weekly report record was incomplete'), 'internal');
  }
  return { exportId, notice };
}

export interface RecordedWeeklyReportParams {
  houseId: string;
  guest: Guest;
  stats: WeekStats;
  weekStart: string;
  phaseRules: PhaseRule;
  basis: WeeklyReportBasis;
}

/**
 * Records the report, then builds the PDF with the recipient, purpose and the
 * server's notice, and returns its path. Nothing is built unless the record
 * was written; nothing is recorded where PDF export is off (iOS) or for a
 * blank recipient or purpose.
 */
export async function exportRecordedWeeklyReport(
  params: RecordedWeeklyReportParams,
): Promise<string> {
  const { houseId, guest, stats, weekStart, phaseRules } = params;
  if (!isPDFExportAvailable()) {
    throw new Error(PDF_UNAVAILABLE_MESSAGE);
  }
  const checked = checkWeeklyReportBasis(params.basis);
  if ('error' in checked) {
    throw coded(new Error('The recipient or purpose is missing'), 'invalid-argument');
  }
  const { notice } = await recordWeeklyReportExport({
    houseId,
    guestId: guest.id,
    weekStart,
    ...checked.basis,
  });
  return exportWeeklyReportPDF(guest, stats, weekStart, phaseRules, { ...checked.basis, notice });
}
