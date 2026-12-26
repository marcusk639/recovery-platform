import {
  TreasuryModel,
  act,
  alertSpy,
  deferred,
  flush,
  hasText,
  icons,
  logError,
  pressText,
  render,
  report,
  setUp,
  spinners,
  texts,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: loading, failure and the Generate button.
setUp();

const generate = TreasuryModel.generateReport as jest.Mock;
const HINT = 'Generate a treasury report for March 2026';

describe('TreasuryReportScreen — loading', () => {
  it('shows only the month header and a large spinner while generating', async () => {
    const pending = deferred();
    generate.mockReturnValueOnce(pending.promise);
    const root = await render();
    expect(texts(root)).toEqual(['March 2026', 'Generating report...']);
    expect(spinners(root)).toHaveLength(1);
    expect(spinners(root)[0].props).toMatchObject({
      size: 'large',
      color: '#1976D2',
    });
    await act(async () => {
      pending.resolve(report());
      await flush();
    });
    expect(hasText(root, 'Generating report...')).toBe(false);
    expect(spinners(root)).toHaveLength(0);
  });

  it('generates once on mount', async () => {
    await render();
    await act(flush);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(TreasuryModel.getSavedReports).not.toHaveBeenCalled();
  });
});

describe('TreasuryReportScreen — report layout', () => {
  it('shows the sections, actions and footer in order', async () => {
    const root = await render();
    const all = texts(root);
    const pick = [
      'March 2026',
      'Summary',
      'Income Breakdown',
      'Expense Breakdown',
      'Transactions (0)',
      'Share as PDF',
      'Share Text',
      'Save Report',
      'Report generated: Mar 15, 2026 2:05 PM',
    ];
    expect(all.filter(t => pick.includes(t))).toEqual(pick);
    expect(all[all.length - 1]).toBe(pick[pick.length - 1]);
    expect(hasText(root, 'Generate Report')).toBe(false);
    expect(hasText(root, 'Regenerate')).toBe(false);
  });

  it('shows the action icons', async () => {
    const root = await render();
    ['file-pdf-box', 'share-variant', 'content-save'].forEach(name =>
      expect(icons(root, name)).toHaveLength(1),
    );
    expect(icons(root, 'share-variant')[0].props.color).toBe('#1976D2');
    expect(icons(root, 'file-pdf-box')[0].props.color).toBe('#FFFFFF');
  });
});

describe('TreasuryReportScreen — generation failure', () => {
  it('logs, alerts the message and offers the Generate button', async () => {
    const failure = new Error('Treasury stats not found');
    generate.mockRejectedValueOnce(failure);
    const root = await render();
    expect(logError).toHaveBeenCalledWith(
      failure,
      'TreasuryReport.generateReport',
    );
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Treasury stats not found'],
    ]);
    expect(texts(root)).toEqual(['March 2026', 'Generate Report', HINT]);
    expect(icons(root, 'file-chart')[0].props).toMatchObject({
      size: 24,
      color: '#FFFFFF',
    });
  });

  it('alerts a generic message for a non-Error failure', async () => {
    generate.mockRejectedValueOnce({code: 'unavailable'});
    await render();
    expect(logError).toHaveBeenCalledWith(
      new Error('[object Object]'),
      'TreasuryReport.generateReport',
    );
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'Failed to generate report. Please try again.'],
    ]);
  });

  it('Generate Report retries the same month and shows the report', async () => {
    generate.mockRejectedValueOnce(new Error('offline'));
    const root = await render();
    generate.mockResolvedValueOnce(report({prudentReserve: 12}));
    await pressText(root, 'Generate Report');
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1]).toEqual(generate.mock.calls[0]);
    expect(hasText(root, '$12.00')).toBe(true);
    expect(hasText(root, 'Generate Report')).toBe(false);
  });

  it('a retry that fails again alerts again', async () => {
    generate.mockRejectedValue(new Error('offline'));
    const root = await render();
    await pressText(root, 'Generate Report');
    expect(alertSpy().mock.calls).toEqual([
      ['Error', 'offline'],
      ['Error', 'offline'],
    ]);
    expect(hasText(root, HINT)).toBe(true);
  });
});
