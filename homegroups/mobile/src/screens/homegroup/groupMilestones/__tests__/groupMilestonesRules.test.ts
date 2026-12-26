import {
  cardFileName,
  EMPTY_DATA,
  formatDate,
  getDaysLabel,
  getDaysUntil,
  MilestoneDoc,
  MILESTONE_THRESHOLDS,
  sobrietyDateInputFor,
} from '../groupMilestonesRules';

const DAY = 24 * 60 * 60 * 1000;
const fakeDoc = (sobrietyDate: string): MilestoneDoc => ({
  memberId: 'g1_uA',
  userId: 'uA',
  displayName: 'Test Member A',
  sobrietyDate,
  milestones: [],
});

afterEach(() => jest.restoreAllMocks());

describe('MILESTONE_THRESHOLDS', () => {
  it('runs from 30 days to 5 years, ascending', () => {
    expect(MILESTONE_THRESHOLDS).toEqual([
      30, 60, 90, 180, 270, 365, 730, 1095, 1460, 1825,
    ]);
  });
});

describe('EMPTY_DATA', () => {
  it('has three empty lists', () => {
    expect(EMPTY_DATA).toEqual({all: [], upcoming: [], recent: []});
  });
});

describe('getDaysLabel', () => {
  it.each([
    [0, '0 Days'],
    [1, '1 Days'],
    [364, '364 Days'],
    [365, '1 Year'],
    [729, '1 Year'],
    [730, '2 Years'],
    [1824, '4 Years'],
    [1825, '5 Years'],
  ])('labels %i as "%s"', (days, label) => {
    expect(getDaysLabel(days)).toBe(label);
  });
});

describe('getDaysUntil', () => {
  const NOW = Date.UTC(2028, 1, 28, 12);
  beforeEach(() => jest.spyOn(Date, 'now').mockReturnValue(NOW));
  const at = (ms: number) => new Date(ms).toISOString();

  it.each([
    ['now', 0, 0],
    ['just under half a day', DAY / 2 - 1, 0],
    ['half a day', DAY / 2, 1],
    ['one day', DAY, 1],
    ['a day and a half', 1.5 * DAY, 2],
    ['one day ago', -DAY, 0],
  ])('counts %s as %i', (_l, offset, days) => {
    expect(getDaysUntil(at(NOW + offset))).toBe(days);
  });

  it('counts across leap day', () => {
    expect(getDaysUntil('2028-03-01T12:00:00.000Z')).toBe(2);
  });
});

describe('formatDate', () => {
  it('formats as a short US date in the device zone', () => {
    const real = Date.prototype.toLocaleDateString;
    const spy = jest
      .spyOn(Date.prototype, 'toLocaleDateString')
      .mockImplementation(function (this: Date, locales, options) {
        return real.call(this, locales, {timeZone: 'Asia/Tokyo', ...options});
      });
    expect(formatDate('2028-02-29T20:00:00.000Z')).toBe('Mar 1, 2028');
    expect(spy).toHaveBeenCalledWith('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  });
});

describe('sobrietyDateInputFor', () => {
  it.each([
    ['2024-02-29T00:00:00.000Z', '2024-02-29'],
    ['2025-03-19T16:00:00.000Z', '2025-03-19'],
    ['2021-03-15', '2021-03-15'],
  ])('reads %s as the UTC date %s', (stored, input) => {
    expect(sobrietyDateInputFor(fakeDoc(stored))).toBe(input);
  });

  it('is empty when there is no date', () => {
    expect(sobrietyDateInputFor(fakeDoc(''))).toBe('');
  });

  it('throws on an unparseable date', () => {
    expect(() => sobrietyDateInputFor(fakeDoc('not a date'))).toThrow(
      RangeError,
    );
  });
});

describe('cardFileName', () => {
  it('replaces every non-alphanumeric character with _', () => {
    expect(cardFileName('Test Group #1', 365)).toBe(
      'Test_Group__1_365day_anniversary',
    );
  });

  it('keeps letters of either case and digits', () => {
    expect(cardFileName('AbC123', 30)).toBe('AbC123_30day_anniversary');
  });
});
