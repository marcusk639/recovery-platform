import {MILESTONES} from '../milestones';
import {
  currentMilestoneIndexFor,
  elapsedSince,
  energyPercentFor,
  hasNextMilestone,
  healthPercentFor,
  isMilestoneDay,
  medallionOffset,
  moneySavedFor,
  nextMilestoneIndexFor,
  progressBetween,
} from '../sobrietyTrackerRules';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = new Date('2026-06-15T12:00:00Z');
const before = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

describe('MILESTONES', () => {
  it('runs from 24 Hours to 5 Years in rising day order with unique keys', () => {
    expect(MILESTONES.map(m => m.days)).toEqual([
      1, 30, 60, 90, 180, 365, 545, 730, 1095, 1460, 1825,
    ]);
    expect(new Set(MILESTONES.map(m => m.key)).size).toBe(MILESTONES.length);
  });
});

describe('elapsedSince', () => {
  it('splits the gap into whole days, leftover hours and leftover minutes', () => {
    expect(elapsedSince(before(45 * DAY + 3 * HOUR + 7 * MINUTE), NOW)).toEqual(
      {days: 45, hours: 3, minutes: 7},
    );
  });

  it('floors every part', () => {
    expect(elapsedSince(before(DAY - 1), NOW)).toEqual({
      days: 0,
      hours: 23,
      minutes: 59,
    });
  });

  it('is all zero at the start instant', () => {
    expect(elapsedSince(NOW.toISOString(), NOW)).toEqual({
      days: 0,
      hours: 0,
      minutes: 0,
    });
  });

  it('floors a future start to negative days', () => {
    expect(elapsedSince(before(-2 * HOUR), NOW).days).toBe(-1);
  });
});

describe('currentMilestoneIndexFor', () => {
  it.each([
    [-1, 0],
    [0, 0],
    [1, 0],
    [29, 0],
    [30, 1],
    [179, 3],
    [180, 4],
    [1824, 9],
    [1825, 10],
    [9999, 10],
  ])('%s days is milestone %s', (days, index) => {
    expect(currentMilestoneIndexFor(days)).toBe(index);
  });
});

describe('next milestone', () => {
  it('is the following milestone until the last', () => {
    expect(nextMilestoneIndexFor(0)).toBe(1);
    expect(nextMilestoneIndexFor(9)).toBe(10);
    expect(hasNextMilestone(9)).toBe(true);
  });

  it('stays on the last milestone once it is reached', () => {
    expect(nextMilestoneIndexFor(10)).toBe(10);
    expect(hasNextMilestone(10)).toBe(false);
  });
});

describe('progressBetween', () => {
  it('is the share of the gap covered', () => {
    expect(progressBetween(45, 1, 2)).toBe(0.5);
    expect(progressBetween(30, 1, 2)).toBe(0);
    expect(progressBetween(100, 3, 4)).toBeCloseTo(10 / 90, 10);
  });

  it('is not clamped below zero before the first milestone', () => {
    expect(progressBetween(0, 0, 1)).toBeCloseTo(-1 / 29, 10);
  });
});

describe('isMilestoneDay', () => {
  it('is true only on the exact day of the current milestone', () => {
    expect(isMilestoneDay(30, 1)).toBe(true);
    expect(isMilestoneDay(31, 1)).toBe(false);
    expect(isMilestoneDay(0, 0)).toBe(false);
    expect(isMilestoneDay(1, 0)).toBe(true);
  });
});

describe('stats', () => {
  it.each([
    [0, 0, 0, 0],
    [45, 450, 15, 22],
    [199, 1990, 66, 99],
    [300, 3000, 100, 100],
    [301, 3010, 100, 100],
  ])('%s days: $%s saved, %s%% health, %s%% energy', (d, saved, h, e) => {
    expect(moneySavedFor(d)).toBe(saved);
    expect(healthPercentFor(d)).toBe(h);
    expect(energyPercentFor(d)).toBe(e);
  });
});

describe('medallionOffset', () => {
  it('steps half a window width per medallion', () => {
    expect(medallionOffset(0, 400)).toBe(0);
    expect(medallionOffset(3, 400)).toBe(600);
  });
});
