/**
 * TreasuryTrendsScreen: the first getTreasuryTrends load, the loading and
 * error states, and what stays on screen after a failed reload.
 */
import {
  alertCalls,
  answer,
  calls,
  deferred,
  has,
  hasText,
  iconNames,
  mockCallable,
  period,
  pressID,
  render,
  result,
  setUp,
  settle,
  texts,
} from '../../../__tests__/treasuryTrendsHarness';

setUp();

describe('first load', () => {
  it('calls getTreasuryTrends once for six monthly periods of the route group', async () => {
    await render();

    expect(calls()).toEqual([
      {
        name: 'getTreasuryTrends',
        data: {groupId: 'g1', granularity: 'monthly', periods: 6},
      },
    ]);
  });

  it('shows the spinner and hides the scroll view until the call settles', async () => {
    const pending = deferred();
    mockCallable.mockImplementation(() => pending.promise);
    const tree = await render();

    expect(hasText(tree.root, 'Loading treasury trends...')).toBe(true);
    expect(tree.root.findAllByType('ActivityIndicator' as any)).toHaveLength(1);
    expect(has(tree.root, 'treasury-trends-scroll')).toBe(false);
    // The controls stay visible while loading.
    expect(has(tree.root, 'treasury-gran-monthly')).toBe(true);
    expect(hasText(tree.root, 'Last 6')).toBe(true);

    pending.resolve({data: result()});
    await settle();

    expect(hasText(tree.root, 'Loading treasury trends...')).toBe(false);
    expect(has(tree.root, 'treasury-trends-scroll')).toBe(true);
  });

  it('renders every card once data arrives, with no empty-screen message', async () => {
    answer(result({trend: [period('Jan 2026', {runningBalance: 5})]}));
    const tree = await render();
    const all = texts(tree.root);

    expect(all).toEqual(
      expect.arrayContaining([
        'Income vs. Expenses',
        'Running Balance',
        'Where Did the Money Go?',
        'Export',
        'Export as CSV',
        'Exports all transactions in the selected period range',
        'Full Year-End Report →',
      ]),
    );
    expect(all).not.toContain('No treasury data');
    expect(iconNames(tree.root)).toEqual(
      expect.arrayContaining([
        'cash-multiple',
        'trending-up',
        'chart-pie',
        'export-variant',
        'file-delimited',
        'file-pdf-box',
      ]),
    );
  });
});

describe('a failed load', () => {
  it('alerts the error message and shows the no-data state', async () => {
    mockCallable.mockRejectedValue(new Error('permission-denied (fake)'));
    const tree = await render();

    expect(alertCalls()).toEqual([['Error', 'permission-denied (fake)']]);
    expect(hasText(tree.root, 'No treasury data')).toBe(true);
    expect(iconNames(tree.root)).toContain('chart-areaspline');
    expect(has(tree.root, 'treasury-export-csv-btn')).toBe(false);
    expect(hasText(tree.root, 'Loading treasury trends...')).toBe(false);
  });

  it('falls back to a generic message when the error has none', async () => {
    mockCallable.mockRejectedValue({});
    await render();

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load treasury trends.'],
    ]);
  });

  it('falls back when the message is an empty string', async () => {
    mockCallable.mockRejectedValue(new Error(''));
    await render();

    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load treasury trends.'],
    ]);
  });

  it('keeps showing the previous data after a reload fails', async () => {
    answer(
      result({
        trend: [period('Jan 2026', {income: 11})],
        totalIncomeAllPeriods: 11,
      }),
    );
    const tree = await render();
    mockCallable.mockRejectedValue(new Error('unavailable (fake)'));

    await pressID(tree.root, 'treasury-gran-quarterly');

    expect(alertCalls()).toEqual([['Error', 'unavailable (fake)']]);
    // The old monthly figures stay up under the now-selected Quarterly toggle.
    expect(hasText(tree.root, 'Total Income: $11.00')).toBe(true);
    expect(hasText(tree.root, 'No treasury data')).toBe(false);
  });
});

describe('an empty result', () => {
  it('treats a null result as no data', async () => {
    answer(null);
    const tree = await render();

    expect(hasText(tree.root, 'No treasury data')).toBe(true);
    expect(alertCalls()).toEqual([]);
  });

  it('shows each card empty state when there are no periods or categories', async () => {
    const tree = await render();
    const all = texts(tree.root);

    expect(all).toEqual(
      expect.arrayContaining([
        'No transaction data yet.',
        'No balance data.',
        'No category data.',
      ]),
    );
    expect(iconNames(tree.root)).toEqual(
      expect.arrayContaining(['cash-remove', 'cash-off', 'chart-pie-outline']),
    );
    expect(all).not.toContain('Current Balance');
    expect(all.some(t => t.startsWith('Total Income'))).toBe(false);
    // The export card still renders for an empty range.
    expect(has(tree.root, 'treasury-export-csv-btn')).toBe(true);
  });
});
