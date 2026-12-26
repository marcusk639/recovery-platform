// Pure formatting rules for AdminDashboardScreen. No React, no store.

export type Period = 'week' | 'month' | 'all_time';

export const PERIOD_LABELS: Record<Period, string> = {
  week: 'This Week',
  month: 'This Month',
  all_time: 'All Time',
};

/** Two decimals, no thousands separator; a negative reads `$-5.00`. */
export const formatCurrency = (amount: number): string => {
  return `$${amount.toFixed(2)}`;
};

/** A 0..1 rate as a whole percentage, e.g. 0.125 -> `13%`. */
export const formatPercent = (value: number): string => {
  return `${Math.round(value * 100)}%`;
};

/** The Alert text for a failed metrics load. */
export const loadErrorMessage = (error: unknown): string =>
  error instanceof Error
    ? error.message
    : typeof error === 'string'
      ? error
      : 'Failed to load dashboard metrics.';

/** The footer's local time (hh:mm AM/PM), or a dash for a bad value. */
export const formatComputedAt = (computedAt: unknown): string =>
  computedAt instanceof Date && !isNaN(computedAt.getTime())
    ? computedAt.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';
