/**
 * Types and pure logic for TreasuryTrendsScreen. Every figure comes from the
 * getTreasuryTrends callable in dollars; the screen formats it, never
 * recomputes it.
 */
import {Dimensions} from 'react-native';

const SCREEN_WIDTH = Dimensions.get('window').width;
export const CHART_WIDTH = SCREEN_WIDTH - 48;

export interface PeriodTreasuryData {
  label: string;
  income: number;
  expenses: number;
  net: number;
  runningBalance?: number;
}

export interface CategoryTotal {
  category: string;
  total: number;
  percentage: number;
  type: 'income' | 'expense';
}

export interface TreasuryTrendsResult {
  groupId: string;
  granularity: 'monthly' | 'quarterly';
  periods: number;
  trend: PeriodTreasuryData[];
  expenseCategories: CategoryTotal[];
  incomeCategories: CategoryTotal[];
  currentBalance: number;
  totalIncomeAllPeriods: number;
  totalExpensesAllPeriods: number;
  computedAt: string;
}

export const PIE_COLORS = [
  '#1976D2',
  '#4CAF50',
  '#F57C00',
  '#E91E63',
  '#9C27B0',
  '#00BCD4',
  '#FF5722',
  '#607D8B',
  '#FFC107',
  '#8BC34A',
];

export type GranularityType = 'monthly' | 'quarterly';
export type PieToggle = 'expense' | 'income';

/** `$` + absolute value to two places: the sign is dropped. */
export const formatCurrency = (amount: number) =>
  `$${Math.abs(amount).toFixed(2)}`;

/** The stepper's next period count, kept within 3 to 12. */
export const nextPeriods = (periods: number, delta: number) =>
  Math.min(12, Math.max(3, periods + delta));

/**
 * The CSV export's first instant: local midnight on the 1st, `periods`
 * months back (x3 when quarterly). setMonth runs before setDate(1), so a
 * 29th-31st can overflow into the following month.
 */
export function exportRangeStart(
  granularity: GranularityType,
  periods: number,
  now: Date = new Date(),
) {
  const rangeStart = new Date(now.getTime());
  if (granularity === 'quarterly') {
    rangeStart.setMonth(rangeStart.getMonth() - periods * 3);
  } else {
    rangeStart.setMonth(rangeStart.getMonth() - periods);
  }
  rangeStart.setDate(1);
  rangeStart.setHours(0, 0, 0, 0);
  return rangeStart;
}

export const exportPeriodLabel = (
  granularity: GranularityType,
  periods: number,
) => `Last ${periods} ${granularity === 'monthly' ? 'Months' : 'Quarters'}`;

export const activeCategories = (
  data: TreasuryTrendsResult | null,
  pieToggle: PieToggle,
) =>
  pieToggle === 'expense'
    ? data?.expenseCategories || []
    : data?.incomeCategories || [];
