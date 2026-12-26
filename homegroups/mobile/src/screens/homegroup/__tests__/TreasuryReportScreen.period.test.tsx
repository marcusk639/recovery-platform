import type {ReactTestInstance} from 'react-test-renderer';
import {
  TreasuryModel,
  act,
  d,
  deferred,
  fakeClock,
  flush,
  hasText,
  icons,
  nextButton,
  pressIcon,
  render,
  report,
  setUp,
  texts,
} from '../../../__tests__/treasuryReportHarness';

// Characterization tests: which month the report covers, the exact period
// handed to TreasuryModel.generateReport, and month navigation.
setUp();

const generate = TreasuryModel.generateReport as jest.Mock;
const endOf = (y: number, m: number, day: number) =>
  new Date(y, m - 1, day, 23, 59, 59, 999);

const monthLabel = (root: ReactTestInstance) =>
  texts(root).find(t => /^[A-Z][a-z]+ \d{4}$/.test(t));

const nextColor = (root: ReactTestInstance) =>
  icons(root, 'chevron-right')[0].props.color;

describe('TreasuryReportScreen — period', () => {
  it('covers the current month, first to last millisecond, local time', async () => {
    const root = await render();
    expect(monthLabel(root)).toBe('March 2026');
    expect(generate.mock.calls).toEqual([
      ['g1', d(2026, 3, 1), endOf(2026, 3, 31)],
    ]);
  });

  it('covers a 29-day February in a leap year', async () => {
    fakeClock(d(2028, 2, 29, 23, 59));
    await render();
    expect(generate.mock.calls).toEqual([
      ['g1', d(2028, 2, 1), endOf(2028, 2, 29)],
    ]);
  });

  it('covers the month when today is its first instant', async () => {
    fakeClock(d(2026, 1, 1));
    const root = await render();
    expect(monthLabel(root)).toBe('January 2026');
    expect(generate.mock.calls).toEqual([
      ['g1', d(2026, 1, 1), endOf(2026, 1, 31)],
    ]);
  });

  it('stamps the footer with the current time', async () => {
    const root = await render();
    expect(hasText(root, 'Report generated: Mar 15, 2026 2:05 PM')).toBe(true);
  });
});

describe('TreasuryReportScreen — month navigation', () => {
  it('disables next (grey) for the current month', async () => {
    const root = await render();
    expect(nextButton(root).props.disabled).toBe(true);
    expect(nextColor(root)).toBe('#E0E0E0');
    expect(icons(root, 'chevron-left')[0].props.color).toBe('#1976D2');
  });

  it('ignores a next press for the current month', async () => {
    const root = await render();
    await act(async () => {
      nextButton(root).props.onPress();
      await flush();
    });
    expect(monthLabel(root)).toBe('March 2026');
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('previous month clears the report and regenerates for that month', async () => {
    const root = await render();
    const pending = deferred();
    generate.mockReturnValueOnce(pending.promise);
    await pressIcon(root, 'chevron-left');
    expect(monthLabel(root)).toBe('February 2026');
    expect(generate.mock.calls[1]).toEqual([
      'g1',
      d(2026, 2, 1),
      endOf(2026, 2, 28),
    ]);
    expect(hasText(root, 'Generating report...')).toBe(true);
    expect(hasText(root, 'Summary')).toBe(false);
    await act(async () => {
      pending.resolve(report({startingBalance: 7}));
      await flush();
    });
    expect(hasText(root, '$7.00')).toBe(true);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('enables next (blue) once a past month is selected, and returns', async () => {
    const root = await render();
    await pressIcon(root, 'chevron-left');
    expect(nextButton(root).props.disabled).toBe(false);
    expect(nextColor(root)).toBe('#1976D2');
    await pressIcon(root, 'chevron-right');
    expect(monthLabel(root)).toBe('March 2026');
    expect(nextButton(root).props.disabled).toBe(true);
    expect(generate.mock.calls.map(c => c[1])).toEqual([
      d(2026, 3, 1),
      d(2026, 2, 1),
      d(2026, 3, 1),
    ]);
  });

  it('steps back across a year boundary', async () => {
    fakeClock(d(2026, 1, 1));
    const root = await render();
    await pressIcon(root, 'chevron-left');
    expect(monthLabel(root)).toBe('December 2025');
    expect(generate.mock.calls[1]).toEqual([
      'g1',
      d(2025, 12, 1),
      endOf(2025, 12, 31),
    ]);
  });

  it('clamps the day on the 31st and can still step forward to now', async () => {
    fakeClock(d(2026, 3, 31, 10));
    const root = await render();
    await pressIcon(root, 'chevron-left');
    await pressIcon(root, 'chevron-left');
    expect(monthLabel(root)).toBe('January 2026');
    expect(nextButton(root).props.disabled).toBe(false);
    await pressIcon(root, 'chevron-right');
    await pressIcon(root, 'chevron-right');
    expect(monthLabel(root)).toBe('March 2026');
    expect(generate.mock.calls.map(c => c[2])).toEqual([
      endOf(2026, 3, 31),
      endOf(2026, 2, 28),
      endOf(2026, 1, 31),
      endOf(2026, 2, 28),
      endOf(2026, 3, 31),
    ]);
  });

  it('a failed month leaves the Generate button with that month in the hint', async () => {
    const root = await render();
    generate.mockRejectedValueOnce(new Error('offline'));
    await pressIcon(root, 'chevron-left');
    expect(hasText(root, 'Generate Report')).toBe(true);
    expect(
      hasText(root, 'Generate a treasury report for February 2026'),
    ).toBe(true);
  });
});
