/**
 * Unit tests for the MyRecoveryJourneyScreen rules. The clock and device
 * zone are pinned, so the local-time logic is the same on any host.
 * Dates are made up.
 */
import {
  pinClock,
  restoreClock,
} from '../../../../__tests__/myRecoveryJourneyQueries';
import {
  MILESTONES_DAYS,
  checkInStreakFrom,
  formatMonthShort,
  formatSobrietyDate,
  getMonthLabel,
  getStepStartDaysAgo,
  gratitudeFrom,
  lastSixMonths,
  meetingsByMonthMapFrom,
  sobrietyFrom,
  stepWorkFrom,
} from '../myRecoveryJourneyRules';

const NOW = '2026-06-16T15:00:00Z';
const DAY = 24 * 60 * 60 * 1000;
const stamp = (iso: string) => ({toDate: () => new Date(iso)});
const filled = (heatmap: boolean[]) =>
  heatmap.map((on, i) => (on ? i : -1)).filter(i => i >= 0);

beforeEach(() => pinClock(NOW));
afterEach(() => {
  jest.restoreAllMocks();
  restoreClock();
});

describe('MILESTONES_DAYS', () => {
  it('lists the seven milestones in order', () => {
    expect(MILESTONES_DAYS).toEqual([
      {days: 30, label: '30d'},
      {days: 60, label: '60d'},
      {days: 90, label: '90d'},
      {days: 180, label: '180d'},
      {days: 365, label: '1yr'},
      {days: 730, label: '2yr'},
      {days: 1095, label: '3yr'},
    ]);
  });
});

describe('getMonthLabel', () => {
  it('formats the local year and zero-padded month', () => {
    expect(getMonthLabel(new Date(2026, 0, 15))).toBe('2026-01');
    expect(getMonthLabel(new Date(2026, 11, 31))).toBe('2026-12');
  });
});

describe('sobrietyFrom', () => {
  const now = () => new Date();

  it('is 0 with no date for no start', () => {
    expect(sobrietyFrom({}, now())).toEqual({
      sobrietyDays: 0,
      sobrietyStartDate: null,
    });
  });

  it('counts whole elapsed days from a Timestamp', () => {
    const start = new Date(Date.parse(NOW) - 30 * DAY + 1).toISOString();
    const result = sobrietyFrom({sobrietyStartDate: stamp(start)}, now());
    expect(result.sobrietyDays).toBe(29);
    expect(result.sobrietyStartDate!.toISOString()).toBe(start);
  });

  it('parses a string start and clamps the future to 0', () => {
    expect(
      sobrietyFrom({sobrietyStartDate: '2026-06-06T15:00:00Z'}, now())
        .sobrietyDays,
    ).toBe(10);
    expect(
      sobrietyFrom({sobrietyStartDate: '2026-07-01T00:00:00Z'}, now())
        .sobrietyDays,
    ).toBe(0);
  });
});

describe('checkInStreakFrom', () => {
  it('reads the stored streak, 0 for missing parts', () => {
    expect(
      checkInStreakFrom({checkInStreak: {currentStreak: 2, longestStreak: 5}}),
    ).toEqual({currentStreak: 2, longestStreak: 5});
    expect(checkInStreakFrom({})).toEqual({currentStreak: 0, longestStreak: 0});
  });
});

describe('stepWorkFrom', () => {
  it('defaults to step 0 of 12 with no start', () => {
    expect(stepWorkFrom({})).toEqual({
      currentStep: 0,
      totalSteps: 12,
      stepStartDate: null,
    });
  });

  it('reads the step and a Timestamp or string start', () => {
    const iso = '2026-06-01T00:00:00.000Z';
    expect(
      stepWorkFrom({currentStep: 4, stepStartDate: stamp(iso)}).stepStartDate!
        .toISOString(),
    ).toBe(iso);
    expect(stepWorkFrom({stepStartDate: iso}).stepStartDate!.toISOString()).toBe(
      iso,
    );
  });
});

describe('gratitudeFrom', () => {
  it('counts dates, picks the newest and maps the last 84 days', () => {
    const result = gratitudeFrom(
      new Set(['2026-03-24', '2026-03-25', '2026-06-15', '2026-06-16']),
      new Date(),
    );
    expect(result.gratitudeEntriesThisYear).toBe(4);
    expect(result.gratitudeLastEntry).toBe('2026-06-16');
    expect(result.gratitudeHeatmap).toHaveLength(84);
    expect(filled(result.gratitudeHeatmap)).toEqual([0, 82, 83]);
  });

  it('has no last entry for no dates', () => {
    const result = gratitudeFrom(new Set(), new Date());
    expect(result.gratitudeLastEntry).toBeNull();
    expect(filled(result.gratitudeHeatmap)).toEqual([]);
  });

  it('steps back by local calendar day across a DST change', () => {
    restoreClock();
    jest.restoreAllMocks();
    pinClock('2026-03-09T00:30:00-05:00', 'America/Chicago');
    const result = gratitudeFrom(
      new Set(['2026-03-07', '2026-03-08']),
      new Date(),
    );
    expect(filled(result.gratitudeHeatmap)).toEqual([81, 82]);
  });
});

describe('meetingsByMonthMapFrom', () => {
  it('counts Timestamps and plain values by local month', () => {
    expect(
      meetingsByMonthMapFrom([
        stamp('2026-05-31T20:00:00Z'),
        '2026-05-01T00:00:00Z',
        stamp('2026-06-02T00:00:00Z'),
      ]),
    ).toEqual({'2026-05': 2, '2026-06': 1});
  });
});

describe('lastSixMonths', () => {
  it('lists six months oldest first, across a year boundary', () => {
    expect(lastSixMonths({'2025-12': 3}, new Date('2026-02-10T12:00:00Z'))).toEqual(
      [
        {month: '2025-09', count: 0},
        {month: '2025-10', count: 0},
        {month: '2025-11', count: 0},
        {month: '2025-12', count: 3},
        {month: '2026-01', count: 0},
        {month: '2026-02', count: 0},
      ],
    );
  });
});

describe('formatters', () => {
  it('formats a sobriety date, empty for none', () => {
    expect(formatSobrietyDate(null)).toBe('');
    expect(formatSobrietyDate(new Date('2024-02-29T12:00:00Z'))).toBe(
      'February 29, 2024',
    );
  });

  it('names a month label', () => {
    expect(formatMonthShort('2026-09')).toBe('Sep');
  });

  it('says how many whole days ago, empty for none', () => {
    expect(getStepStartDaysAgo(null)).toBe('');
    expect(getStepStartDaysAgo(new Date('2026-06-13T16:00:00Z'))).toBe(
      '2 days ago',
    );
  });
});
