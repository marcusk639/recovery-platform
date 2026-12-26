/**
 * TreasuryTrendsScreen export card: the CSV export (its Firestore query, what
 * it hands TreasuryExportService, the busy and error states) and the
 * Year-End report link. Zone-dependent range starts are in the .zones suite.
 */
import {
  alertCalls,
  byTestID,
  deferred,
  exportAndShare,
  getOpLog,
  hasText,
  iconNames,
  mockNavigate,
  mockRouteParams,
  pressID,
  pressableOf,
  pressStep,
  render,
  resetOpLog,
  seedQuery,
  setNow,
  setUp,
  settle,
  Timestamp,
  act,
} from '../../../__tests__/treasuryTrendsHarness';

setUp();

const at = (iso: string) => Timestamp.fromDate(new Date(iso));

/** Renders, clears the load from the op log, runs `arrange`, then exports. */
async function exportNow(arrange: () => void = () => {}) {
  const tree = await render();
  resetOpLog();
  arrange();
  await pressID(tree.root, 'treasury-export-csv-btn');
  return tree;
}

describe('CSV export', () => {
  it('queries the group transactions from the range start, oldest first', async () => {
    await exportNow();

    expect(getOpLog()).toEqual([
      {
        op: 'getDocs',
        path: 'transactions',
        constraints: [
          ['where', 'groupId', '==', 'g1'],
          ['where', 'createdAt', '>=', expect.any(Date)],
          ['orderBy', 'createdAt', 'asc'],
        ],
      },
    ]);
  });

  it('hands every matching transaction, id first, to the export service', async () => {
    const seed = () =>
      seedQuery('transactions', [
        {
          id: 't-b',
          groupId: 'g1',
          type: 'expense',
          amount: 12.34,
          category: 'Rent (fake)',
          createdAt: at('2026-11-20T12:00:00Z'),
        },
        {
          id: 't-a',
          groupId: 'g1',
          type: 'income',
          amount: 5,
          category: 'Basket (fake)',
          createdAt: at('2026-11-02T12:00:00Z'),
        },
        {
          id: 't-other',
          groupId: 'g2',
          type: 'income',
          amount: 999,
          createdAt: at('2026-11-10T12:00:00Z'),
        },
      ]);
    setNow('2026-12-15T12:00:00Z');
    await exportNow(seed);

    expect(exportAndShare).toHaveBeenCalledTimes(1);
    const [txs, name, label] = exportAndShare.mock.calls[0];
    expect(txs).toEqual([
      {
        id: 't-a',
        groupId: 'g1',
        type: 'income',
        amount: 5,
        category: 'Basket (fake)',
        createdAt: at('2026-11-02T12:00:00Z'),
      },
      {
        id: 't-b',
        groupId: 'g1',
        type: 'expense',
        amount: 12.34,
        category: 'Rent (fake)',
        createdAt: at('2026-11-20T12:00:00Z'),
      },
    ]);
    expect(name).toBe('Fake Group');
    expect(label).toBe('Last 6 Months');
  });

  it.each([
    ['monthly', 0, 'Last 6 Months'],
    ['monthly', -3, 'Last 3 Months'],
    ['monthly', 6, 'Last 12 Months'],
    ['quarterly', 0, 'Last 6 Quarters'],
    ['quarterly', -3, 'Last 3 Quarters'],
  ])('labels a %s export stepped by %p as "%s"', async (gran, steps, text) => {
    const tree = await render();
    await pressID(tree.root, `treasury-gran-${gran}`);
    for (let i = 0; i < Math.abs(steps); i++) {
      await pressStep(tree.root, steps < 0 ? 'left' : 'right');
    }
    await pressID(tree.root, 'treasury-export-csv-btn');

    expect(exportAndShare.mock.calls[0][2]).toBe(text);
  });

  it('passes the route group name through unchanged', async () => {
    mockRouteParams.groupName = 'Another Fake Group';
    await exportNow();

    expect(exportAndShare.mock.calls[0][1]).toBe('Another Fake Group');
  });

  it('shows a spinner and disables the button while exporting', async () => {
    const pending = deferred<void>();
    exportAndShare.mockImplementation(() => pending.promise);
    const tree = await render();
    const btn = () => byTestID(tree.root, 'treasury-export-csv-btn')[0];
    expect(btn().props.accessibilityState?.disabled ?? false).toBe(false);

    let done!: Promise<void>;
    await act(async () => {
      done = pressableOf(btn()).props.onPress();
    });

    expect(btn().props.accessibilityState?.disabled).toBe(true);
    expect(btn().findAllByType('ActivityIndicator' as any)).toHaveLength(1);
    expect(hasText(btn(), 'Export as CSV')).toBe(false);
    expect(iconNames(btn())).not.toContain('file-delimited');

    pending.resolve();
    await act(async () => {
      await done;
    });
    await settle();

    expect(btn().props.accessibilityState?.disabled).toBe(false);
    expect(hasText(btn(), 'Export as CSV')).toBe(true);
    expect(alertCalls()).toEqual([]);
  });

  it('alerts the export error and re-enables the button', async () => {
    exportAndShare.mockRejectedValue(new Error('share sheet failed (fake)'));
    const tree = await exportNow();

    expect(alertCalls()).toEqual([
      ['Export Error', 'share sheet failed (fake)'],
    ]);
    const btn = byTestID(tree.root, 'treasury-export-csv-btn')[0];
    expect(btn.props.accessibilityState?.disabled).toBe(false);
    expect(hasText(btn, 'Export as CSV')).toBe(true);
  });

  it('falls back to a generic export message', async () => {
    exportAndShare.mockRejectedValue({});
    await exportNow();

    expect(alertCalls()).toEqual([
      ['Export Error', 'Failed to export transactions.'],
    ]);
  });

  it('alerts when the transactions query fails, without exporting', async () => {
    const {failNext} = require('../../../../__mocks__/firebase-modular/log');
    await exportNow(() =>
      failNext('getDocs', new Error('missing index (fake)'), 'transactions'),
    );

    expect(alertCalls()).toEqual([['Export Error', 'missing index (fake)']]);
    expect(exportAndShare).not.toHaveBeenCalled();
  });

  it('does not reload the trends when exporting', async () => {
    const {calls} = require('../../../__tests__/treasuryTrendsHarness');
    await exportNow();

    expect(calls()).toHaveLength(1);
  });
});

describe('Year-End report link', () => {
  it('opens YearEndSummary for the route group', async () => {
    mockRouteParams.groupId = 'g-fake-7';
    mockRouteParams.groupName = 'Fake Group Seven';
    const tree = await render();
    await pressID(tree.root, 'year-end-report-link');

    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith('YearEndSummary', {
      groupId: 'g-fake-7',
      groupName: 'Fake Group Seven',
    });
    expect(exportAndShare).not.toHaveBeenCalled();
  });
});
