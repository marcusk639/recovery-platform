// M7 (2026-12-15): the one-off recount of every house's currentCapacity (the
// number of residents with status 'active'), against an in-memory store. Dry
// run is the default and writes nothing; --apply writes only changed houses.
jest.mock('../../scripts/scriptBootstrap', () => ({}));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(() => require('../helpers/memFirestore').memDb, {
    FieldValue: require('../helpers/memFirestore').fieldValue,
  }),
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);

import { mem, memDb } from '../helpers/memFirestore';
import { exitCode, main, run } from '../../scripts/backfillHouseOccupancy';

let log: jest.SpyInstance;
beforeEach(() => {
  mem.reset();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => log.mockRestore());

const seed = () => {
  mem.seed('houses/drifted', { name: 'Oak Street House', currentCapacity: 5 });
  mem.seed('houses/negative', { name: 'Elm', currentCapacity: -1 });
  mem.seed('houses/right', { name: 'Pine', currentCapacity: 1 });
  mem.seed('houses/missingField', { name: 'Birch' });
  mem.seed('guests/a', { houseId: 'drifted', status: 'active', firstName: 'Alex' });
  mem.seed('guests/b', { houseId: 'drifted', status: 'active' });
  mem.seed('guests/c', { houseId: 'drifted', status: 'discharged' });
  mem.seed('guests/d', { houseId: 'right', status: 'active' });
};

it('reports without writing in a dry run (the default)', async () => {
  seed();
  const counts = await main([]);
  expect(counts).toEqual({ houses: 4, changed: 3, unchanged: 1, failed: [] });
  expect(mem.writes).toHaveLength(0);
  expect(mem.get('houses/drifted')?.currentCapacity).toBe(5);
});

it('writes the active-resident count of each changed house on --apply', async () => {
  seed();
  const counts = await run(memDb, true);
  expect(counts).toEqual({ houses: 4, changed: 3, unchanged: 1, failed: [] });
  expect(mem.get('houses/drifted')).toEqual({ name: 'Oak Street House', currentCapacity: 2 });
  expect(mem.get('houses/negative')?.currentCapacity).toBe(0);
  expect(mem.get('houses/missingField')?.currentCapacity).toBe(0);
  expect(mem.writes.filter((w) => w.path === 'houses/right')).toHaveLength(0);
});

it('is safe to re-run: a second apply writes nothing', async () => {
  seed();
  await run(memDb, true);
  const writes = mem.writes.length;
  expect(await run(memDb, true)).toEqual({ houses: 4, changed: 0, unchanged: 4, failed: [] });
  expect(mem.writes.length).toBe(writes);
});

it('logs house ids and counts only, never names', async () => {
  seed();
  await run(memDb, false);
  const out = log.mock.calls.map((c) => c.join(' ')).join('\n');
  expect(out).toContain('drifted: 5 -> 2');
  expect(out).not.toContain('Oak Street House');
  expect(out).not.toContain('Alex');
});

it('logs a failed house by id, carries on with the rest, and exits non-zero', async () => {
  seed();
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  // Houses are read in id order: 'drifted' is the first recount.
  jest.spyOn(memDb, 'runTransaction').mockRejectedValueOnce(new Error('contention'));
  try {
    const counts = await run(memDb, true);
    expect(counts).toEqual({ houses: 3, changed: 2, unchanged: 1, failed: ['drifted'] });
    expect(mem.get('houses/drifted')?.currentCapacity).toBe(5);
    expect(mem.get('houses/negative')?.currentCapacity).toBe(0);
    expect(error).toHaveBeenCalledWith('  drifted: recount failed', expect.any(Error));
    expect(log.mock.calls.map((c) => c.join(' ')).join('\n')).toContain('Failed: drifted');
    expect(exitCode(counts)).toBe(1);
    expect(exitCode({ ...counts, failed: [] })).toBe(0);
  } finally {
    error.mockRestore();
    jest.restoreAllMocks();
  }
});
