import type {ReactTestInstance} from 'react-test-renderer';
import {
  TreasuryModel,
  act,
  alertSpy,
  d,
  deferred,
  flush,
  hasText,
  icons,
  logError,
  mockRouteParams,
  nextButton,
  pressIcon,
  pressText,
  render,
  report,
  savedReport,
  setUp,
  texts,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: opening a saved report (route savedReportId).
setUp();

const generate = TreasuryModel.generateReport as jest.Mock;
const getSaved = TreasuryModel.getSavedReports as jest.Mock;
const BANNER = 'Viewing saved report from Feb 3, 2026';
const endOf = (y: number, m: number, day: number) =>
  new Date(y, m - 1, day, 23, 59, 59, 999);

const monthLabel = (root: ReactTestInstance) =>
  texts(root).find(t => /^[A-Z][a-z]+ \d{4}$/.test(t));

beforeEach(() => {
  mockRouteParams.savedReportId = 'saved-1';
});

/** The model returns the same objects on every call. */
function savedList(...reports: Record<string, unknown>[]) {
  getSaved.mockResolvedValue(reports);
}

describe('TreasuryReportScreen — saved report', () => {
  it('shows the saved report, its month and the banner without generating', async () => {
    savedList(savedReport({id: 'other'}), savedReport());
    const root = await render();
    expect(getSaved.mock.calls[0]).toEqual(['g1']);
    expect(monthLabel(root)).toBe('January 2026');
    expect(hasText(root, BANNER)).toBe(true);
    expect(icons(root, 'file-document-outline')[0].props).toMatchObject({
      size: 16,
      color: '#FF9800',
    });
    expect(hasText(root, 'Regenerate')).toBe(true);
    expect(texts(root)).toContain('$10.00');
    expect(generate).not.toHaveBeenCalled();
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it('fetches the list again once after moving to the saved month', async () => {
    savedList(savedReport());
    await render();
    expect(getSaved).toHaveBeenCalledTimes(2);
  });

  it('hides the loaded report while the list is fetched the second time', async () => {
    const saved = savedReport();
    const second = deferred();
    getSaved
      .mockResolvedValueOnce([saved])
      .mockReturnValueOnce(second.promise);
    const root = await render();
    expect(getSaved).toHaveBeenCalledTimes(2);
    expect(hasText(root, BANNER)).toBe(true);
    expect(hasText(root, 'Generating report...')).toBe(true);
    expect(hasText(root, 'Summary')).toBe(false);
    await act(async () => {
      second.resolve([saved]);
      await flush();
    });
    expect(hasText(root, 'Summary')).toBe(true);
    expect(getSaved).toHaveBeenCalledTimes(2);
    expect(alertSpy()).not.toHaveBeenCalled();
  });

  it('enables next for the saved month', async () => {
    savedList(savedReport());
    const root = await render();
    expect(nextButton(root).props.disabled).toBe(false);
  });

  it('shows the loading state while the saved list loads', async () => {
    const pending = deferred();
    getSaved.mockReturnValueOnce(pending.promise);
    const root = await render();
    expect(hasText(root, 'Generating report...')).toBe(true);
    expect(hasText(root, 'Generate Report')).toBe(false);
    await act(async () => {
      pending.resolve([savedReport()]);
      await flush();
    });
    expect(hasText(root, BANNER)).toBe(true);
  });

  it('Regenerate drops the banner and generates the saved month fresh', async () => {
    savedList(savedReport());
    const root = await render();
    generate.mockResolvedValue(report({startingBalance: 33}));
    await pressText(root, 'Regenerate');
    expect(hasText(root, BANNER)).toBe(false);
    expect(generate.mock.calls).toEqual([
      ['g1', d(2026, 1, 1), endOf(2026, 1, 31)],
    ]);
    expect(texts(root)).toContain('$33.00');
    expect(monthLabel(root)).toBe('January 2026');
    expect(getSaved).toHaveBeenCalledTimes(2);
  });

  it('Regenerate shows the loading state while generating', async () => {
    savedList(savedReport());
    const root = await render();
    const pending = deferred();
    generate.mockReturnValueOnce(pending.promise);
    await pressText(root, 'Regenerate');
    expect(hasText(root, 'Generating report...')).toBe(true);
    expect(hasText(root, 'Summary')).toBe(false);
    await act(async () => {
      pending.resolve(report());
      await flush();
    });
    expect(hasText(root, 'Summary')).toBe(true);
  });

  it('a month change reloads the saved report and snaps back to its month', async () => {
    savedList(savedReport());
    const root = await render();
    await pressIcon(root, 'chevron-left');
    expect(monthLabel(root)).toBe('January 2026');
    expect(hasText(root, BANNER)).toBe(true);
    expect(getSaved).toHaveBeenCalledTimes(4);
    expect(generate).not.toHaveBeenCalled();
  });

  it('a month change hides the banner while the saved list reloads', async () => {
    savedList(savedReport());
    const root = await render();
    const pending = deferred();
    getSaved.mockReturnValueOnce(pending.promise);
    await pressIcon(root, 'chevron-left');
    expect(monthLabel(root)).toBe('December 2025');
    expect(hasText(root, BANNER)).toBe(false);
    expect(hasText(root, 'Generating report...')).toBe(true);
    await act(async () => {
      pending.resolve([savedReport()]);
      await flush();
    });
    expect(hasText(root, BANNER)).toBe(true);
  });

  it('alerts when the id is not in the list and generates the current month', async () => {
    savedList(savedReport({id: 'other'}));
    const root = await render();
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Saved report not found'],
    ]);
    expect(generate.mock.calls).toEqual([
      ['g1', d(2026, 3, 1), endOf(2026, 3, 31)],
    ]);
    expect(hasText(root, BANNER)).toBe(false);
    expect(monthLabel(root)).toBe('March 2026');
    expect(hasText(root, 'Summary')).toBe(true);
  });

  it('shows the Generate button, not loading, while that fallback generates', async () => {
    savedList();
    const pending = deferred();
    generate.mockReturnValueOnce(pending.promise);
    const root = await render();
    expect(hasText(root, 'Generating report...')).toBe(false);
    expect(hasText(root, 'Generate Report')).toBe(true);
    await act(async () => {
      pending.resolve(report());
      await flush();
    });
    expect(hasText(root, 'Summary')).toBe(true);
  });

  it('logs and alerts when the list fails, then generates the current month', async () => {
    const failure = new Error('permission-denied');
    getSaved.mockRejectedValue(failure);
    const root = await render();
    expect(logError).toHaveBeenCalledWith(
      failure,
      'TreasuryReport.loadSavedReport',
    );
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Failed to load saved report'],
    ]);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0][1]).toEqual(d(2026, 3, 1));
    expect(hasText(root, 'Summary')).toBe(true);
  });

  it('wraps a non-Error list failure for the log', async () => {
    getSaved.mockRejectedValue('boom');
    await render();
    expect(logError).toHaveBeenCalledWith(
      new Error('boom'),
      'TreasuryReport.loadSavedReport',
    );
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Failed to load saved report'],
    ]);
  });

  it('shows the saved report transactions and figures', async () => {
    savedList(
      savedReport({
        totalIncome: 5,
        transactions: [
          {id: 's1', type: 'income', amount: 5, category: 'Other'},
        ],
      }),
    );
    const root = await render();
    expect(texts(root)).toEqual(
      expect.arrayContaining(['+$5.00', 'Transactions (1)', 'N/A', 'Other']),
    );
  });
});
