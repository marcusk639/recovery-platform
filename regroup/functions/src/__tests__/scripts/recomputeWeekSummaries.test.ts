// scripts/recomputeWeekSummaries.ts: the owner's way to fill a week that the
// weeklyTransfers run missed. Dry run by default.
jest.mock('../../scripts/scriptBootstrap', () => ({}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

import { FakeFirestore, asFirestore } from '../activities/fakeFirestore';
import { parseArgs, recomputeWeek } from '../../scripts/recomputeWeekSummaries';

const NOW = new Date('2026-01-20T12:00:00Z');

describe('parseArgs', () => {
  it('reads --at and defaults to a dry run', () => {
    expect(parseArgs(['--at', '2026-01-18T08:00:00Z'], NOW)).toEqual({
      at: new Date('2026-01-18T08:00:00Z'),
      apply: false,
    });
    expect(parseArgs(['--at', '2026-01-18T08:00:00Z', '--apply'], NOW).apply).toBe(true);
  });

  it('refuses a missing or unparseable --at', () => {
    expect(() => parseArgs([], NOW)).toThrow('--at');
    expect(() => parseArgs(['--at', '--apply'], NOW)).toThrow('--at');
    expect(() => parseArgs(['--at', 'last sunday'], NOW)).toThrow('--at');
  });

  it('refuses a time in the future', () => {
    expect(() => parseArgs(['--at', '2026-01-25T08:00:00Z'], NOW)).toThrow('future');
  });
});

describe('recomputeWeek', () => {
  let db: FakeFirestore;
  beforeEach(() => {
    db = new FakeFirestore();
    db.seed('houses', 'h1', { timezone: 'America/Chicago' });
    db.seed('guests', 'g1', { houseId: 'h1', status: 'active', userId: 'u1' });
    db.seed('guests', 'g2', { houseId: 'h1', status: 'discharged', userId: 'u2' });
  });

  it('a dry run counts the active residents and writes nothing', async () => {
    const out = await recomputeWeek(asFirestore(db), {
      at: new Date('2026-01-11T08:00:00Z'),
      apply: false,
    });

    expect(out).toEqual({ dryRun: true, activeResidents: 1 });
    expect(db.writes).toEqual([]);
  });

  it("--apply writes the missed week's summaries", async () => {
    const out = await recomputeWeek(asFirestore(db), {
      at: new Date('2026-01-11T08:00:00Z'),
      apply: true,
    });

    expect(out).toMatchObject({ dryRun: false, residents: 1, written: 1 });
    expect(db.read('week-summaries', 'g1_2026-01-05')).toMatchObject({ activityCount: 0 });
  });
});
