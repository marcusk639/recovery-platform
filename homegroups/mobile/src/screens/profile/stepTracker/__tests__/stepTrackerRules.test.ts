import type {CompletedStep} from '../../../../types/schema';
import {
  STEP_STATEMENTS,
  formatTimestamp,
  isStepCompleted,
  sortedByStep,
  stepStatementFor,
} from '../stepTrackerRules';

const done = (step: number) =>
  ({step, completedAt: null, durationDays: 1}) as unknown as CompletedStep;

// Noon UTC: the same calendar day in every zone from -11 to +11.
const NOON = '2026-03-01T12:00:00.000Z';

describe('stepStatementFor', () => {
  it('has the twelve statements', () => {
    expect(STEP_STATEMENTS).toHaveLength(12);
  });

  it('maps step 1 and step 12 to the first and last statement', () => {
    expect(stepStatementFor(1)).toBe(STEP_STATEMENTS[0]);
    expect(stepStatementFor(12)).toBe(STEP_STATEMENTS[11]);
    expect(stepStatementFor(1).startsWith('We admitted')).toBe(true);
  });

  it('is empty outside 1-12', () => {
    expect(stepStatementFor(0)).toBe('');
    expect(stepStatementFor(13)).toBe('');
    expect(stepStatementFor(-1)).toBe('');
  });
});

describe('isStepCompleted', () => {
  it('is true only for a step in the list', () => {
    expect(isStepCompleted([done(1), done(3)], 3)).toBe(true);
    expect(isStepCompleted([done(1), done(3)], 2)).toBe(false);
    expect(isStepCompleted([], 1)).toBe(false);
  });
});

describe('sortedByStep', () => {
  it('sorts ascending without touching the input', () => {
    const input = [done(3), done(1), done(2)];
    expect(sortedByStep(input).map(c => c.step)).toEqual([1, 2, 3]);
    expect(input.map(c => c.step)).toEqual([3, 1, 2]);
    expect(sortedByStep(input)).not.toBe(input);
  });
});

describe('formatTimestamp', () => {
  it('formats a Timestamp-like value through toDate', () => {
    expect(formatTimestamp({toDate: () => new Date(NOON)})).toBe(
      'Mar 1, 2026',
    );
  });

  it('formats a plain date string or epoch number', () => {
    expect(formatTimestamp(NOON)).toBe('Mar 1, 2026');
    expect(formatTimestamp(Date.parse(NOON))).toBe('Mar 1, 2026');
  });

  it('says "Unknown date" when missing', () => {
    expect(formatTimestamp(null)).toBe('Unknown date');
    expect(formatTimestamp(undefined)).toBe('Unknown date');
    expect(formatTimestamp(0)).toBe('Unknown date');
    expect(formatTimestamp('')).toBe('Unknown date');
  });

  it('says "Unknown date" when toDate throws', () => {
    expect(
      formatTimestamp({
        toDate: () => {
          throw new Error('fake bad timestamp');
        },
      }),
    ).toBe('Unknown date');
  });

  it('passes an unparseable value through as "Invalid Date"', () => {
    expect(formatTimestamp('not a date')).toBe('Invalid Date');
  });

  it('formats in the zone toLocaleDateString uses', () => {
    const real = Date.prototype.toLocaleDateString;
    const spy = jest
      .spyOn(Date.prototype, 'toLocaleDateString')
      .mockImplementation(function (this: Date, locales, options) {
        return real.call(this, locales, {timeZone: 'Asia/Tokyo', ...options});
      });
    try {
      expect(formatTimestamp('2026-03-10T23:30:00.000Z')).toBe('Mar 11, 2026');
    } finally {
      spy.mockRestore();
    }
  });
});
