// M7 (2026-12-15): the daily sweep that recounts every house's currentCapacity
// (its residents with status 'active'), so a recount that onGuestWrite failed
// to make is corrected within a day. Writes only a changed house; a failing
// house is logged by id and the others are still swept.
jest.mock('firebase-functions/v2', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: unknown) => handler,
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);

import { logger } from 'firebase-functions/v2';
import { mem, memDb } from '../helpers/memFirestore';
import { houseOccupancySweep, runOccupancySweep } from '../../scheduled/houseOccupancySweep';

const run = houseOccupancySweep as unknown as () => Promise<void>;

beforeEach(() => {
  mem.reset();
  jest.clearAllMocks();
  mem.seed('houses/drifted', { name: 'Oak Street House', currentCapacity: 5 });
  mem.seed('houses/right', { name: 'Pine', currentCapacity: 1 });
  mem.seed('guests/a', { houseId: 'drifted', status: 'active', firstName: 'Alex' });
  mem.seed('guests/b', { houseId: 'drifted', status: 'discharged' });
  mem.seed('guests/c', { houseId: 'right', status: 'active' });
});

it('recounts every house and writes only the changed ones', async () => {
  const result = await runOccupancySweep();
  expect(result).toMatchObject({ houses: 2, changed: 1, unchanged: 1, failed: [] });
  expect(mem.get('houses/drifted')?.currentCapacity).toBe(1);
  expect(mem.writes.filter((w) => w.path === 'houses/right')).toHaveLength(0);
});

it('logs a failing house by id, sweeps the rest, then fails the run', async () => {
  jest.spyOn(memDb, 'runTransaction').mockRejectedValueOnce(new Error('contention'));
  try {
    await expect(run()).rejects.toThrow('house_occupancy.sweep_failed');
    expect(mem.get('houses/right')?.currentCapacity).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(
      'house_occupancy.recount_failed',
      expect.objectContaining({ houseId: 'drifted', error: 'contention' }),
    );
  } finally {
    jest.restoreAllMocks();
  }
});

it('logs ids and counts only, never names', async () => {
  await run();
  const logged = JSON.stringify([
    (logger.info as jest.Mock).mock.calls,
    (logger.error as jest.Mock).mock.calls,
  ]);
  expect(logged).toContain('house_occupancy.swept');
  expect(logged).not.toContain('Oak Street House');
  expect(logged).not.toContain('Alex');
});
