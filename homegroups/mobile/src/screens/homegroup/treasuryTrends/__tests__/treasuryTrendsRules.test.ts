import {pinZone} from '../../../../__tests__/treasuryTrendsQueries';
import {
  activeCategories,
  CHART_WIDTH,
  exportPeriodLabel,
  exportRangeStart,
  formatCurrency,
  nextPeriods,
  PIE_COLORS,
  TreasuryTrendsResult,
} from '../treasuryTrendsRules';
import {Dimensions} from 'react-native';

afterEach(() => jest.restoreAllMocks());

describe('formatCurrency', () => {
  it.each([
    [0, '$0.00'],
    [12.5, '$12.50'],
    [1999, '$1999.00'],
    [-42.25, '$42.25'],
    [1.005, '$1.00'],
    [0.005, '$0.01'],
  ])('%p -> %s', (amount, text) => {
    expect(formatCurrency(amount)).toBe(text);
  });
});

describe('nextPeriods', () => {
  it.each([
    [6, 1, 7],
    [6, -1, 5],
    [3, -1, 3],
    [12, 1, 12],
    [11, 5, 12],
    [4, -5, 3],
  ])('%p with step %p -> %p', (periods, delta, next) => {
    expect(nextPeriods(periods, delta)).toBe(next);
  });
});

describe('exportRangeStart', () => {
  const iso = (zone: string, now: string, ...args: [any, number]) => {
    pinZone(zone);
    return exportRangeStart(args[0], args[1], new Date(now)).toISOString();
  };

  it('monthly: local midnight on the 1st, periods months back', () => {
    expect(iso('UTC', '2026-12-15T12:00:00Z', 'monthly', 6)).toBe(
      '2026-06-01T00:00:00.000Z',
    );
  });

  it('quarterly: periods x 3 months back, not a quarter start', () => {
    expect(iso('UTC', '2026-12-15T12:00:00Z', 'quarterly', 3)).toBe(
      '2026-03-01T00:00:00.000Z',
    );
  });

  it('overflows a 31st into the next month before taking the 1st', () => {
    expect(iso('Asia/Tokyo', '2026-03-31T00:00:00Z', 'monthly', 6)).toBe(
      '2025-09-30T15:00:00.000Z',
    );
  });

  it('uses the device zone: Chicago is still on 31 Dec', () => {
    expect(iso('America/Chicago', '2027-01-01T05:30:00Z', 'monthly', 6)).toBe(
      '2026-07-01T05:00:00.000Z',
    );
  });

  it('does not change the date it is given', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    exportRangeStart('monthly', 6, now);

    expect(now.toISOString()).toBe('2026-12-15T12:00:00.000Z');
  });
});

describe('exportPeriodLabel', () => {
  it('names months or quarters', () => {
    expect(exportPeriodLabel('monthly', 6)).toBe('Last 6 Months');
    expect(exportPeriodLabel('quarterly', 3)).toBe('Last 3 Quarters');
  });
});

describe('activeCategories', () => {
  const data = {
    expenseCategories: [{category: 'Rent (fake)'}],
    incomeCategories: [{category: 'Basket (fake)'}],
  } as unknown as TreasuryTrendsResult;

  it('picks the toggled list', () => {
    expect(activeCategories(data, 'expense')).toBe(data.expenseCategories);
    expect(activeCategories(data, 'income')).toBe(data.incomeCategories);
  });

  it('is empty without data or without the list', () => {
    expect(activeCategories(null, 'expense')).toEqual([]);
    expect(activeCategories({} as TreasuryTrendsResult, 'income')).toEqual([]);
  });
});

it('charts are the window width less 48, with ten pie colours', () => {
  expect(CHART_WIDTH).toBe(Dimensions.get('window').width - 48);
  expect(PIE_COLORS).toHaveLength(10);
});
