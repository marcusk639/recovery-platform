/**
 * Body of the `weeklyTransfers` scheduled function (Sundays 08:00 UTC; see the
 * wrapper in `./index.ts`). The name is kept so the deployed function and its
 * scheduler job stay the same.
 *
 * Recomputes every active resident's summary for the week that is ending, in
 * their house's time zone, with the recompute the activity trigger runs
 * (activities/syncWeekSummary.ts). The point is the resident who logged nothing:
 * the trigger never fires for them, so their week would have no summary at all.
 * Phase advancement counts consecutive compliant weeks over a resident's latest
 * summaries (mobile services/phaseAdvancement.ts) and the history chart lists
 * them, so a missing week would be skipped instead of counting as an empty one.
 * For a resident who did log, the recompute writes nothing unless the summary
 * drifted from the activities.
 *
 * It writes week-summaries only. Until 2026-12 it also rewrote every house
 * document to append a `health` score nothing reads and moved each resident's
 * currentWeekId, and it found residents by the house's `id` field, which two
 * production houses lacked (util/guest.ts, deleted in #373). Logs ids and
 * counts only.
 */
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import {
  GUEST_CHANGED,
  RecomputeOptions,
  SummaryTarget,
  recomputeWeekSummary,
} from '../activities/syncWeekSummary';
import { claimsHouseAdminCheck } from '../activities/activityTrust';
import { resolveTimeZone, weekStartFor } from '../activities/weekSummaryMath';

type Firestore = FirebaseFirestore.Firestore;

export interface WeeklyRunResult {
  /** Active resident docs found. */
  residents: number;
  /** Summaries written: an idle week created, or a drifted one corrected. */
  written: number;
  /** Active resident docs with no house, or gone by the time they were read. */
  skipped: number;
}

export interface WeeklyRunDeps {
  db?: Firestore;
  isHouseAdmin?: RecomputeOptions['isHouseAdmin'];
}

const isGuestChanged = (error: unknown) =>
  error instanceof Error && error.message === GUEST_CHANGED;

const houseIdOf = (data: Record<string, unknown> | undefined): string | null =>
  typeof data?.houseId === 'string' && data.houseId !== '' ? data.houseId : null;

export async function runWeeklyTransfers(
  now: Date = new Date(),
  { db = admin.firestore(), isHouseAdmin }: WeeklyRunDeps = {},
): Promise<WeeklyRunResult> {
  const at = Number.isNaN(now.getTime()) ? new Date() : now;
  // One checker for the whole run: it caches each uid's Auth claims, so a staff
  // member who logged for many residents costs one getUser, not one per resident.
  // A failed lookup is evicted from its cache, so sharing it is safe. The claims
  // may be up to one run (540 s) old, as in the backfill script.
  const options: RecomputeOptions = { isHouseAdmin: isHouseAdmin ?? claimsHouseAdminCheck() };

  // Each house's zone is read once, from the house doc named by the resident's
  // houseId; null when that house doc is gone (nothing to keep a week for).
  const zones = new Map<string, Promise<string | null>>();
  const zoneOf = (houseId: string): Promise<string | null> => {
    let zone = zones.get(houseId);
    if (!zone) {
      zone = db
        .collection('houses')
        .doc(houseId)
        .get()
        .then((snap) => {
          if (!snap.exists) return null;
          const { timeZone, fallback } = resolveTimeZone(snap.data()?.timezone);
          if (fallback) logger.warn('weekly_summaries.timezone_fallback', { houseId, timeZone });
          return timeZone;
        });
      zones.set(houseId, zone);
    }
    return zone;
  };
  const targetFor = async (guestId: string, houseId: string): Promise<SummaryTarget | null> => {
    const timeZone = await zoneOf(houseId);
    if (!timeZone) {
      logger.warn('weekly_summaries.house_missing', { guestId, houseId });
      return null;
    }
    return { guestId, houseId, weekStart: weekStartFor(at, timeZone), timeZone };
  };
  const recompute = async (target: SummaryTarget | null) =>
    target ? recomputeWeekSummary(db, target, options) : null;

  const residents = await db.collection('guests').where('status', '==', 'active').get();
  const result: WeeklyRunResult = { residents: residents.size, written: 0, skipped: 0 };
  const failed: string[] = [];

  for (const resident of residents.docs) {
    const guestId = resident.id;
    const houseId = houseIdOf(resident.data());
    if (!houseId) {
      logger.warn('weekly_summaries.no_house', { guestId });
      result.skipped++;
      continue;
    }
    try {
      let outcome;
      try {
        outcome = await recompute(await targetFor(guestId, houseId));
      } catch (error) {
        if (!isGuestChanged(error)) throw error;
        // The resident moved house, or the house changed zone, since this run
        // read them: forget the cached zones and recompute the week of the house
        // the resident is in now.
        zones.delete(houseId);
        const movedTo = houseIdOf((await db.collection('guests').doc(guestId).get()).data());
        if (movedTo) zones.delete(movedTo);
        outcome = movedTo ? await recompute(await targetFor(guestId, movedTo)) : null;
      }
      if (!outcome || outcome.skipped) result.skipped++;
      else if (outcome.changed) result.written++;
    } catch (error) {
      failed.push(guestId);
      logger.error('weekly_summaries.resident_failed', { guestId, houseId, error });
    }
  }

  logger.info('weekly_summaries.done', { ...result, failed: failed.length });
  // Every resident had a turn; failing the run makes Cloud Scheduler and the
  // "Regroup: money-path errors" log alert (Cloud Monitoring) show it. Nothing
  // reruns it: fill the missed week with `npm run weekly:summaries -- --at
  // <ISO time inside that week> --apply` (scripts/recomputeWeekSummaries.ts;
  // without --apply it is a dry run).
  if (failed.length > 0) {
    throw new Error(`weeklyTransfers: ${failed.length} of ${result.residents} residents failed`);
  }
  return result;
}
