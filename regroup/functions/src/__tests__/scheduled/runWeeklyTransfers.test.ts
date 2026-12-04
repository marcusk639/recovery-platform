/**
 * Tests for the `runWeeklyTransfers` helper and the `weeklyTransfers` wrapper.
 *
 * The job recomputes every active resident's summary for the week that is
 * ending, with the same recompute the activity trigger runs, so a resident who
 * logged nothing still gets an all-zero week (phase advancement counts
 * consecutive compliant weeks over the latest summaries; a missing week would be
 * skipped instead of breaking the streak). It writes nothing but week-summaries.
 *
 * The db is FakeFirestore and the recompute is the real one.
 */
const mockScheduleOpts: unknown[] = [];
jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: jest.fn((opts: unknown, handler: unknown) => {
    mockScheduleOpts.push(opts);
    return handler;
  }),
}));

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../api/firestore', () => ({
  houseCollection: { get: jest.fn() },
  app: {},
}));

import { FakeFirestore, asFirestore } from '../activities/fakeFirestore';
import * as syncWeekSummary from '../../activities/syncWeekSummary';
import * as activityTrust from '../../activities/activityTrust';
import * as weeklyModule from '../../scheduled/weeklyTransfers';
import { runWeeklyTransfers } from '../../scheduled/weeklyTransfers';
import { weeklyTransfers } from '../../scheduled';
import { Timestamp } from 'firebase-admin/firestore';

// Sunday 2026-01-18 08:00 UTC: the schedule's moment. Every North American zone
// is still in the week of Monday 2026-01-12.
const SUNDAY_RUN = new Date('2026-01-18T08:00:00Z');
const WEEK = '2026-01-12';

let db: FakeFirestore;
const isHouseAdmin = async () => false;
const run = (at: Date = SUNDAY_RUN) =>
  runWeeklyTransfers(at, { db: asFirestore(db), isHouseAdmin });
const summary = (guestId: string, week = WEEK) => db.read('week-summaries', `${guestId}_${week}`);
const nonSummaryWrites = () => db.writes.filter((w) => w.collection !== 'week-summaries');

beforeEach(() => {
  db = new FakeFirestore();
  db.seed('houses', 'h1', { timezone: 'America/Chicago' });
  db.seed('guests', 'g1', { houseId: 'h1', status: 'active', userId: 'u1' });
});

afterEach(() => jest.restoreAllMocks());

describe('runWeeklyTransfers', () => {
  it('creates an all-zero summary for an active resident who logged nothing this week', async () => {
    await run();

    expect(summary('g1')).toMatchObject({
      id: `g1_${WEEK}`,
      guestId: 'g1',
      houseId: 'h1',
      startDate: WEEK,
      endDate: '2026-01-18',
      activityCount: 0,
      stats: {
        choresCompleted: 0,
        meetingsAttended: 0,
        hoursWorked: 0,
        medicationTaken: 0,
        primarySupporterMet: 0,
      },
    });
    expect(Object.keys(summary('g1')!.dailyStats)).toHaveLength(7);
  });

  it('leaves an up-to-date summary alone on a second run', async () => {
    const first = await run();
    const writes = db.writes.length;
    const second = await run();

    expect(first.written).toBe(1);
    expect(second.written).toBe(0);
    expect(db.writes).toHaveLength(writes);
  });

  it("corrects a summary that drifted from the week's activities", async () => {
    db.seed('activities', 'a1', {
      guestId: 'g1',
      houseId: 'h1',
      type: 'chore',
      status: 'active',
      loggedBy: 'u1',
      timestamp: Timestamp.fromDate(new Date('2026-01-14T18:00:00Z')),
      data: {},
    });
    db.seed('week-summaries', `g1_${WEEK}`, {
      id: `g1_${WEEK}`,
      guestId: 'g1',
      houseId: 'h1',
      startDate: WEEK,
      endDate: '2026-01-18',
      stats: {
        choresCompleted: 5,
        meetingsAttended: 0,
        hoursWorked: 0,
        medicationTaken: 0,
        primarySupporterMet: 0,
      },
      dailyStats: {},
      activityCount: 5,
    });

    await run();

    expect(summary('g1')!.stats.choresCompleted).toBe(1);
    expect(summary('g1')!.activityCount).toBe(1);
  });

  it("keys each resident's week by their own house's time zone", async () => {
    db.seed('houses', 'nz', { timezone: 'Pacific/Auckland' });
    db.seed('guests', 'g2', { houseId: 'nz', status: 'active', userId: 'u2' });
    // Monday 03:00 UTC: still Sunday in Chicago, already Monday afternoon in Auckland.
    const mondayEarlyUtc = new Date('2026-01-19T03:00:00Z');

    await run(mondayEarlyUtc);

    expect(summary('g1', '2026-01-12')).toBeDefined();
    expect(summary('g2', '2026-01-19')).toBeDefined();
    expect(summary('g2', '2026-01-12')).toBeUndefined();
  });

  // 2026-11-29: the old job queried residents by the house's `id` field, which two
  // production houses lack (the run failed) and five set to another id.
  it("finds the house by its document id, whatever the house's id field says", async () => {
    db.seed('houses', 'h2', { timezone: 'America/Denver', id: 'some-other-house' });
    db.seed('houses', 'h3', { timezone: 'America/Denver' });
    db.seed('guests', 'g2', { houseId: 'h2', status: 'active', userId: 'u2' });
    db.seed('guests', 'g3', { houseId: 'h3', status: 'active', userId: 'u3' });

    const result = await run();

    expect(result).toMatchObject({ residents: 3, written: 3, skipped: 0 });
    expect(summary('g2')!.houseId).toBe('h2');
    expect(summary('g3')!.houseId).toBe('h3');
  });

  it('uses the default zone for a house with no time zone', async () => {
    db.seed('houses', 'h1', {});
    // Monday 02:00 UTC: Sunday night in New York (the default), Monday in UTC.
    await run(new Date('2026-01-19T02:00:00Z'));

    expect(summary('g1', '2026-01-12')).toBeDefined();
  });

  it('covers active residents only', async () => {
    db.seed('guests', 'g2', { houseId: 'h1', status: 'discharged', userId: 'u2' });

    const result = await run();

    expect(result.residents).toBe(1);
    expect(summary('g2')).toBeUndefined();
  });

  it('skips an active resident with no house and still covers the others', async () => {
    db.seed('guests', 'g0', { status: 'active', userId: 'u0' });

    const result = await run();

    expect(result).toMatchObject({ residents: 2, written: 1, skipped: 1 });
    expect(summary('g1')).toBeDefined();
  });

  it('writes week summaries and nothing else: no house or resident document', async () => {
    db.seed('guests', 'g2', { houseId: 'h1', status: 'active', userId: 'u2' });

    await run();

    expect(nonSummaryWrites()).toEqual([]);
    expect(db.read('houses', 'h1')).toEqual({ timezone: 'America/Chicago' });
  });

  it('shares one admin-claims checker across every resident in a run', async () => {
    db.seed('guests', 'g2', { houseId: 'h1', status: 'active', userId: 'u2' });
    db.seed('guests', 'g3', { houseId: 'h1', status: 'active', userId: 'u3' });
    const checker = jest.fn(async () => false);
    const factory = jest.spyOn(activityTrust, 'claimsHouseAdminCheck').mockReturnValue(checker);
    const recompute = jest.spyOn(syncWeekSummary, 'recomputeWeekSummary');

    await runWeeklyTransfers(SUNDAY_RUN, { db: asFirestore(db) });

    expect(factory).toHaveBeenCalledTimes(1);
    expect(recompute).toHaveBeenCalledTimes(3);
    for (const call of recompute.mock.calls) expect(call[2]?.isHouseAdmin).toBe(checker);
  });

  it('keeps going when one resident fails, then rejects naming how many failed', async () => {
    db.seed('guests', 'g2', { houseId: 'h1', status: 'active', userId: 'u2' });
    db.failTransactions = 1; // g1's recompute (the first) throws

    await expect(run()).rejects.toThrow('weeklyTransfers: 1 of 2 residents failed');
    expect(summary('g1')).toBeUndefined();
    expect(summary('g2')).toBeDefined();
  });

  it('re-reads a resident who moved house mid-run and recomputes the new house week', async () => {
    db.seed('houses', 'nz', { timezone: 'Pacific/Auckland' });
    const real = syncWeekSummary.recomputeWeekSummary;
    jest.spyOn(syncWeekSummary, 'recomputeWeekSummary').mockImplementationOnce(async () => {
      db.seed('guests', 'g1', { houseId: 'nz', status: 'active', userId: 'u1' });
      throw Object.assign(new Error(syncWeekSummary.GUEST_CHANGED), { code: 'aborted' });
    });
    jest.spyOn(syncWeekSummary, 'recomputeWeekSummary').mockImplementation(real);

    await run(new Date('2026-01-19T03:00:00Z'));

    expect(summary('g1', '2026-01-19')!.houseId).toBe('nz');
  });

  it('re-reads the zone when the house changed zone mid-run, for that resident and the next', async () => {
    db.seed('guests', 'g2', { houseId: 'h1', status: 'active', userId: 'u2' });
    const real = syncWeekSummary.recomputeWeekSummary;
    jest.spyOn(syncWeekSummary, 'recomputeWeekSummary').mockImplementationOnce(async () => {
      db.seed('houses', 'h1', { timezone: 'Pacific/Auckland' });
      throw Object.assign(new Error(syncWeekSummary.GUEST_CHANGED), { code: 'aborted' });
    });
    jest.spyOn(syncWeekSummary, 'recomputeWeekSummary').mockImplementation(real);

    // Monday 03:00 UTC: Sunday in Chicago, Monday in Auckland.
    await expect(run(new Date('2026-01-19T03:00:00Z'))).resolves.toMatchObject({ written: 2 });
    expect(summary('g1', '2026-01-19')).toBeDefined();
    expect(summary('g2', '2026-01-19')).toBeDefined();
    expect(summary('g1', '2026-01-12')).toBeUndefined();
  });

  it('skips a resident whose house no longer exists', async () => {
    db.seed('guests', 'g2', { houseId: 'deleted-house', status: 'active', userId: 'u2' });

    const result = await run();

    expect(result).toMatchObject({ residents: 2, written: 1, skipped: 1 });
    expect(summary('g2')).toBeUndefined();
  });

  it('lands on the same Monday-to-Sunday week in the zones furthest from UTC', async () => {
    db.seed('houses', 'hi', { timezone: 'Pacific/Honolulu' }); // Saturday 22:00 at the run
    db.seed('houses', 'ki', { timezone: 'Pacific/Kiritimati' }); // Sunday 22:00 at the run
    db.seed('guests', 'g2', { houseId: 'hi', status: 'active', userId: 'u2' });
    db.seed('guests', 'g3', { houseId: 'ki', status: 'active', userId: 'u3' });

    await run();

    expect(summary('g2')).toBeDefined();
    expect(summary('g3')).toBeDefined();
  });

  it('recovers a missed week when rerun with a time inside that week', async () => {
    await run(new Date('2026-01-11T08:00:00Z')); // the Sunday a week earlier

    expect(summary('g1', '2026-01-05')).toMatchObject({
      startDate: '2026-01-05',
      activityCount: 0,
    });
  });

  it('resolves with nothing to do when no resident is active', async () => {
    db.collections.get('guests')!.clear();

    await expect(run()).resolves.toEqual({ residents: 0, written: 0, skipped: 0 });
    expect(db.writes).toEqual([]);
  });

  it('uses the current time when given an invalid date', async () => {
    jest.useFakeTimers({ now: SUNDAY_RUN, advanceTimers: true });
    try {
      await run(new Date('nope'));
    } finally {
      jest.useRealTimers();
    }

    expect(summary('g1')).toBeDefined();
  });
});

describe('weeklyTransfers wrapper', () => {
  it('keeps its Sunday 08:00 UTC schedule, with time for a large house list', () => {
    expect(mockScheduleOpts).toContainEqual({
      schedule: '0 8 * * 0',
      timeZone: 'UTC',
      timeoutSeconds: 540,
    });
  });

  it('passes the scheduled time to the helper', async () => {
    const spy = jest
      .spyOn(weeklyModule, 'runWeeklyTransfers')
      .mockResolvedValue({ residents: 0, written: 0, skipped: 0 });

    await (weeklyTransfers as unknown as (e: unknown) => Promise<void>)({
      scheduleTime: '2026-01-18T08:00:00Z',
    });

    expect(spy).toHaveBeenCalledWith(SUNDAY_RUN);
  });
});
