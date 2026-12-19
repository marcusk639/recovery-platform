/**
 * recordWeeklyReportExport: the server record of the phone's weekly compliance
 * report (owner decision 2026-12-15). The phone (GuestHome's "Export
 * Compliance Report") and the operator portal's print view build one
 * resident's week as a PDF on the device; before either builds anything it
 * calls this, and builds and shares the PDF only if it succeeds.
 *
 * It mirrors the court export's gate and record (callable/compliance.ts):
 * owners (primary or co-owner) and managers only, by live claims and the
 * house-roles record; the resident must belong to the house; and the export
 * record plus the resident's accounting-of-disclosures entry are written by
 * recordComplianceExport (complianceAudit.ts), marked `kind: 'weeklyReport'`.
 * No tier gate: the weekly report has never been behind the paywall. No
 * consent record: owner and manager exports need none (same decision). The
 * shared demo account is refused first: it discloses nothing real, and these
 * records are kept forever.
 *
 * Returns the export id and the 42 CFR part 2 notice (complianceNotice.ts),
 * which the PDF prints with the recipient and purpose, so the clients never
 * hold their own copy of the regulation's text.
 *
 * Logs ids and the caller's tier only, never names, the recipient or the
 * purpose.
 */
import { onCall, HttpsError } from '../util/sentry/https';
import { logger } from 'firebase-functions';
import { z } from 'zod';
import { getGuest } from '../api/firestore';
import { houseTierOf } from '../util/houseRoles';
import { parseInput } from '../validation';
import { refuseDemoAccount } from '../util/demoAccount';
import { recordComplianceExport } from './complianceAudit';
import { PART2_REDISCLOSURE_NOTICE } from './complianceNotice';

/**
 * What the weekly report prints (the phone's services/weeklyReportHtml.ts):
 * the resident's name and phase, then meetings, chores, work hours,
 * medication and sponsor meetings against the phase's rules. Change it with
 * that report.
 */
export const WEEKLY_REPORT_CATEGORIES = [
  'profile',
  'phase',
  'meetings',
  'chores',
  'workHours',
  'medication',
  'supporterMeetings',
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back a week may start: about a year. */
const MAX_WEEKS_BACK_DAYS = 365;

/** The UTC midnight of a YYYY-MM-DD date, or null when it isn't a real day. */
function calendarDay(date: string): number | null {
  const [y, m, d] = date.split('-').map(Number);
  const at = Date.UTC(y, m - 1, d);
  return new Date(at).toISOString().slice(0, 10) === date ? at : null;
}

/**
 * A week the report can cover: not more than a day ahead of today in UTC (a
 * house zone ahead of UTC may already be in tomorrow), nor more than a year
 * back. Read at call time.
 */
function inReportRange(weekStart: number): boolean {
  const today = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  return weekStart <= today + DAY_MS && weekStart >= today - MAX_WEEKS_BACK_DAYS * DAY_MS;
}

// A Firestore document id that is one path segment: no '/', no '.' or '..'.
const docId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);

const weeklyReportSchema = z.object({
  houseId: docId,
  guestId: docId,
  // The week's first day, as the phone's week summary names it.
  weekStart: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .refine((s) => calendarDay(s) !== null, 'Invalid week')
    .refine((s) => inReportRange(calendarDay(s) ?? NaN), 'Week out of range'),
  // As the court export (complianceExport): required, stored on the record
  // and printed with the Part 2 notice.
  recipient: z.string().trim().min(1).max(200),
  purpose: z.string().trim().min(1).max(500),
});

export const recordWeeklyReportExport = onCall(async (request) => {
  refuseDemoAccount(request.auth);
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');

  const { houseId, guestId, weekStart, recipient, purpose } = parseInput<
    z.infer<typeof weeklyReportSchema>
  >(weeklyReportSchema, request.data);

  // Tier first, so an outsider learns nothing about the house or resident.
  const callerRole = await houseTierOf(request.auth.uid, houseId);
  if (callerRole !== 'owner' && callerRole !== 'manager') {
    throw new HttpsError(
      'permission-denied',
      "Only the house's owners and managers can export compliance reports",
    );
  }

  const guest = (await getGuest(guestId)) as { houseId?: unknown } | undefined;
  if (!guest || guest.houseId !== houseId) {
    throw new HttpsError('not-found', 'Resident not found in this house');
  }

  const endDate = new Date(calendarDay(weekStart)! + 6 * DAY_MS).toISOString().slice(0, 10);
  let exportId: string;
  try {
    exportId = await recordComplianceExport(
      {
        kind: 'weeklyReport',
        houseId,
        residentId: guestId,
        guestIds: [guestId],
        callerUid: request.auth.uid,
        callerRole,
        recipient,
        purpose,
        format: 'pdf',
        startDate: weekStart,
        endDate,
        categories: WEEKLY_REPORT_CATEGORIES,
      },
      [{ guestId, categories: WEEKLY_REPORT_CATEGORIES }],
    );
  } catch (err) {
    logger.error('recordWeeklyReportExport: audit record not written', { houseId, guestId, err });
    throw new HttpsError('internal', "Couldn't record the report. Please try again.");
  }

  logger.info('recordWeeklyReportExport: recorded', { houseId, guestId, exportId, callerRole });
  return { exportId, notice: PART2_REDISCLOSURE_NOTICE };
});
