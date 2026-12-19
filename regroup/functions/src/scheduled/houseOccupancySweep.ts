/**
 * Daily recount of every house's currentCapacity (M7, 2026-12-15): the house's
 * residents with status 'active' (houses/occupancy.ts). onGuestWrite recounts
 * on every guest change; this catches a recount that failed or was skipped,
 * so a wrong count lasts at most a day. Writes only a changed house; a failing
 * house is logged by id and the rest are still swept, then the run fails so
 * the error is visible. Logs house ids and counts only.
 */
import { logger } from 'firebase-functions/v2';
import { onSchedule } from '../util/sentry/scheduler';
import { ratsFirestore } from '../api/firestore';
import { recountEveryHouse, OccupancySweep } from '../houses/occupancySweep';

export async function runOccupancySweep(): Promise<OccupancySweep> {
  const sweep = await recountEveryHouse(ratsFirestore, true, (houseId, err) =>
    logger.error('house_occupancy.recount_failed', {
      houseId,
      error: (err as Error).message,
    }),
  );
  logger.info('house_occupancy.swept', {
    houses: sweep.houses,
    changed: sweep.changed,
    unchanged: sweep.unchanged,
    failed: sweep.failed.length,
    changedHouseIds: sweep.changes.map((c) => c.houseId),
  });
  return sweep;
}

export const houseOccupancySweep = onSchedule(
  { schedule: '30 3 * * *', timeZone: 'UTC', timeoutSeconds: 540 },
  async () => {
    const sweep = await runOccupancySweep();
    // Every other house was still swept; failing the run makes it visible.
    if (sweep.failed.length > 0) throw new Error('house_occupancy.sweep_failed');
  },
);
