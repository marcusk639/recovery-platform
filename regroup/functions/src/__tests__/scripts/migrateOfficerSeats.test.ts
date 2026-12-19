// D27 (owner 2026-12-18): the one-off copy of each Oxford house's active
// auto-id officer per role to the role-keyed seat officers/{role}, against an
// in-memory store. Dry run is the default and writes nothing.
jest.mock('../../scripts/scriptBootstrap', () => ({}));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(() => require('../helpers/memFirestore').memDb, {
    FieldValue: require('../helpers/memFirestore').fieldValue,
    Timestamp: jest.requireActual('firebase-admin').firestore.Timestamp,
  }),
}));
jest.mock('../../api/firestore', () => require('../helpers/memFirestore').apiFirestore);

import { mem, memDb } from '../helpers/memFirestore';
import { exitCode, main, run } from '../../scripts/migrateOfficerSeats';

let log: jest.SpyInstance;
let errorLog: jest.SpyInstance;
beforeEach(() => {
  mem.reset();
  log = jest.spyOn(console, 'log').mockImplementation(() => {});
  errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  log.mockRestore();
  errorLog.mockRestore();
});

const officer = (house: string, id: string, data: Record<string, unknown>) =>
  mem.seed(`houses/${house}/officers/${id}`, { houseId: house, isActive: true, ...data });
const holder = (
  house: string,
  id: string,
  role: string,
  userId: string,
  extra: Record<string, unknown> = {},
) =>
  officer(house, id, {
    role,
    userId,
    name: 'Pat Example',
    termStartDate: '2026-10-01',
    termEndDate: '2027-03-30',
    electedAt: '2026-10-01T10:00:00.000Z',
    ...extra,
  });
const guest = (id: string, house: string, userId: string, status = 'active') =>
  mem.seed(`guests/${id}`, { houseId: house, userId, status, firstName: 'Pat' });
const seat = (house: string, role: string) => mem.get(`houses/${house}/officers/${role}`);
const active = (house: string, id: string) => mem.get(`houses/${house}/officers/${id}`)?.isActive;
/** 00:00 UTC of the day after termEndDate 2027-03-30. */
const TERM_ENDS = Date.UTC(2027, 2, 31) / 1000;

const seedOne = () => {
  mem.seed('houses/ox', { houseType: 'oxford', name: 'Elm House' });
  holder('ox', 'auto1', 'treasurer', 'u1');
  guest('g1', 'ox', 'u1');
};

it('copies the active holder to officers/{role} with guestId and termEndsAt, and deactivates the old doc', async () => {
  seedOne();

  const counts = await run(memDb, true);

  expect(counts).toMatchObject({
    houses: 1,
    copied: 1,
    deactivated: 1,
    skipped: [],
    multiple: [],
    failed: [],
  });
  expect(seat('ox', 'treasurer')).toEqual({
    id: 'treasurer',
    role: 'treasurer',
    houseId: 'ox',
    isActive: true,
    name: 'Pat Example',
    userId: 'u1',
    guestId: 'g1',
    termStartDate: '2026-10-01',
    termEndDate: '2027-03-30',
    termEndsAt: { _seconds: TERM_ENDS, _nanoseconds: 0 },
    electedAt: '2026-10-01T10:00:00.000Z',
  });
  expect(active('ox', 'auto1')).toBe(false);
});

it('fills a name-only onboarding seat, keeping its name when the holder has none', async () => {
  mem.seed('houses/ox', { oxfordEnabled: true });
  officer('ox', 'president', { role: 'president', name: 'Sam (onboarding)' });
  holder('ox', 'auto2', 'president', 'u2', {
    name: undefined,
    createdAt: '2026-09-01T00:00:00.000Z',
  });
  guest('g2', 'ox', 'u2');

  await run(memDb, true);

  expect(seat('ox', 'president')).toMatchObject({
    name: 'Sam (onboarding)',
    userId: 'u2',
    guestId: 'g2',
    createdAt: '2026-09-01T00:00:00.000Z',
  });
});

it.each<[string, () => void, string]>([
  [
    'no active guest has the userId',
    () => guest('g1', 'ox', 'u1', 'discharged'),
    'no_active_guest',
  ],
  [
    'two active guests have it',
    () => {
      guest('g1', 'ox', 'u1');
      guest('g9', 'ox', 'u1');
    },
    'several_active_guests',
  ],
  ['the active guest is in another house', () => guest('g1', 'other', 'u1'), 'no_active_guest'],
])(
  'skips the seat when %s, writes nothing for it, and reports it',
  async (_l, seedGuests, reason) => {
    mem.seed('houses/ox', { houseType: 'oxford' });
    holder('ox', 'auto1', 'treasurer', 'u1');
    seedGuests();

    const counts = await run(memDb, true);

    expect(counts.skipped).toEqual([
      { houseId: 'ox', role: 'treasurer', officerId: 'auto1', reason },
    ]);
    expect(seat('ox', 'treasurer')).toBeUndefined();
    expect(active('ox', 'auto1')).toBe(true);
    expect(mem.writes).toHaveLength(0);
  },
);

it.each([
  ['missing', undefined],
  ['not a date', 'next spring'],
  ['not a real day', '2027-02-30'],
])('skips and reports a seat whose termEndDate is %s', async (_l, termEndDate) => {
  mem.seed('houses/ox', { houseType: 'oxford' });
  holder('ox', 'auto1', 'treasurer', 'u1', { termEndDate });
  guest('g1', 'ox', 'u1');

  const counts = await run(memDb, true);

  expect(counts.skipped).toEqual([
    { houseId: 'ox', role: 'treasurer', officerId: 'auto1', reason: 'bad_term_end' },
  ]);
  expect(seat('ox', 'treasurer')).toBeUndefined();
});

it('several active holders of one role: the latest elected is copied, the others deactivated and reported', async () => {
  mem.seed('houses/ox', { houseType: 'oxford' });
  holder('ox', 'older', 'treasurer', 'u1', { electedAt: '2026-08-01T00:00:00.000Z' });
  holder('ox', 'newer', 'treasurer', 'u2', { electedAt: '2026-11-01T00:00:00.000Z' });
  guest('g1', 'ox', 'u1');
  guest('g2', 'ox', 'u2');

  const counts = await run(memDb, true);

  expect(seat('ox', 'treasurer')).toMatchObject({ userId: 'u2', guestId: 'g2' });
  expect(active('ox', 'newer')).toBe(false);
  expect(active('ox', 'older')).toBe(false);
  expect(counts.multiple).toEqual([
    { houseId: 'ox', role: 'treasurer', kept: 'newer', deactivated: ['older'] },
  ]);
  expect(counts).toMatchObject({ copied: 1, deactivated: 2 });
});

it('never overwrites a seat a manager already assigned; a stale old holder is deactivated', async () => {
  mem.seed('houses/ox', { houseType: 'oxford' });
  officer('ox', 'treasurer', { role: 'treasurer', id: 'treasurer', userId: 'u7', guestId: 'g7' });
  holder('ox', 'auto1', 'treasurer', 'u1');
  guest('g1', 'ox', 'u1');

  const counts = await run(memDb, true);

  expect(seat('ox', 'treasurer')).toMatchObject({ userId: 'u7', guestId: 'g7' });
  expect(active('ox', 'auto1')).toBe(false);
  expect(counts).toMatchObject({ copied: 0, alreadyAssigned: 1, deactivated: 1 });
});

it('leaves non-Oxford houses and inactive holders alone', async () => {
  mem.seed('houses/trad', { houseType: 'traditional' });
  holder('trad', 'auto1', 'treasurer', 'u1');
  guest('g1', 'trad', 'u1');
  mem.seed('houses/ox', { houseType: 'oxford' });
  holder('ox', 'gone', 'secretary', 'u3', { isActive: false });

  const counts = await run(memDb, true);

  expect(counts).toMatchObject({ houses: 1, copied: 0, deactivated: 0 });
  expect(mem.writes).toHaveLength(0);
});

it('reports without writing in a dry run (the default)', async () => {
  seedOne();

  const counts = await main([]);

  expect(counts).toMatchObject({ houses: 1, copied: 1, deactivated: 1 });
  expect(mem.writes).toHaveLength(0);
  expect(seat('ox', 'treasurer')).toBeUndefined();
});

it('is safe to re-run: a second apply writes nothing', async () => {
  seedOne();
  await run(memDb, true);
  const writes = mem.writes.length;

  expect(await run(memDb, true)).toMatchObject({
    copied: 0,
    deactivated: 0,
    skipped: [],
    failed: [],
  });
  expect(mem.writes.length).toBe(writes);
});

it('carries on past a failed house, lists it, and exits 1', async () => {
  seedOne();
  mem.seed('houses/ok', { houseType: 'oxford' });
  mem.beforeCommit = () => {
    throw new Error('firestore unavailable');
  };

  const counts = await run(memDb, true);

  expect(counts.failed).toEqual(['ox']);
  expect(exitCode(counts)).toBe(1);
  expect(exitCode({ ...counts, failed: [] })).toBe(0);
});

it('logs house, role and officer ids and counts only, never names', async () => {
  seedOne();
  mem.seed('houses/ox2', { houseType: 'oxford' });
  holder('ox2', 'auto5', 'comptroller', 'u5');

  await run(memDb, false);

  const output = [...log.mock.calls, ...errorLog.mock.calls].flat().map(String).join('\n');
  expect(output).toContain('auto5');
  expect(output).not.toMatch(/Pat|Elm House/);
});
