/**
 * StepTrackerScreen characterization: the collapsible Previous Steps card and
 * the date formatting it shares with "Started:", pinned to three zones.
 */
import {
  hasText,
  icons,
  mockState,
  press,
  progressFixture,
  render,
  setUp,
  texts,
  ts,
  useZone,
} from '../../../__tests__/stepTrackerHarness';

setUp();

const HEADER = (n: number) => `Previous Steps (${n})`;
/** Row texts after the header (the current-step card also reads "Step N"). */
const rows = (root: Awaited<ReturnType<typeof render>>) => {
  const all = texts(root);
  return all
    .slice(all.findIndex(t => t.startsWith('Previous Steps')) + 1)
    .filter(t => /^Step \d+$/.test(t) || t.startsWith('Completed '));
};

describe('Previous Steps', () => {
  it('is hidden when nothing is completed', async () => {
    mockState.progress = progressFixture({completedSteps: []});
    const root = await render();
    expect(texts(root).some(t => t.startsWith('Previous Steps'))).toBe(false);
  });

  it('starts collapsed with a down chevron and the count', async () => {
    const root = await render();
    expect(hasText(root, HEADER(2))).toBe(true);
    expect(icons(root)).toContain('chevron-down-outline');
    expect(icons(root)).not.toContain('chevron-up-outline');
    expect(rows(root)).toEqual([]);
  });

  it('expands to list each step in step order, and collapses again', async () => {
    mockState.progress = progressFixture({
      currentStep: 4,
      completedSteps: [
        {step: 3, completedAt: ts('2026-03-05T12:00:00.000Z'), durationDays: 1},
        {step: 1, completedAt: ts('2026-01-10T12:00:00.000Z'), durationDays: 9},
        {step: 2, completedAt: ts('2026-02-20T12:00:00.000Z'), durationDays: 0},
      ],
    });
    const root = await render();
    await press(root, HEADER(3));
    expect(icons(root)).toContain('chevron-up-outline');
    expect(rows(root)).toEqual([
      'Step 1',
      'Completed Jan 10, 2026 • 9 days',
      'Step 2',
      'Completed Feb 20, 2026 • 0 days',
      'Step 3',
      'Completed Mar 5, 2026 • 1 day',
    ]);
    // Each row has its own tick, besides the header chevron.
    expect(icons(root).filter(n => n === 'checkmark-circle')).toHaveLength(3);
    await press(root, HEADER(3));
    expect(rows(root)).toEqual([]);
    expect(icons(root)).toContain('chevron-down-outline');
  });

  it('does not reorder the store array', async () => {
    const completedSteps = [
      {step: 2, completedAt: ts('2026-02-20T12:00:00.000Z'), durationDays: 4},
      {step: 1, completedAt: ts('2026-01-10T12:00:00.000Z'), durationDays: 9},
    ];
    mockState.progress = progressFixture({completedSteps});
    const root = await render();
    await press(root, HEADER(2));
    expect(completedSteps.map(c => c.step)).toEqual([2, 1]);
  });

  it('is shown on the sponsor view too', async () => {
    const root = await render({userId: 'fake-sponsee-uid'});
    await press(root, HEADER(2));
    expect(rows(root)).toHaveLength(4);
  });
});

describe('date formatting', () => {
  const completedAt = (value: unknown) =>
    progressFixture({completedSteps: [{step: 1, completedAt: value, durationDays: 2}]});

  const firstRowDate = async () => {
    const root = await render();
    await press(root, HEADER(1));
    return texts(root).find(t => t.startsWith('Completed '));
  };

  it('says "Unknown date" for a missing timestamp', async () => {
    mockState.progress = completedAt(null);
    expect(await firstRowDate()).toBe('Completed Unknown date • 2 days');
  });

  it('says "Unknown date" when toDate throws', async () => {
    mockState.progress = completedAt({
      toDate: () => {
        throw new Error('fake bad timestamp');
      },
    });
    expect(await firstRowDate()).toBe('Completed Unknown date • 2 days');
  });

  it('formats a plain ISO string or epoch number without toDate', async () => {
    mockState.progress = completedAt('2026-04-15T12:00:00.000Z');
    expect(await firstRowDate()).toBe('Completed Apr 15, 2026 • 2 days');
    mockState.progress = completedAt(Date.parse('2026-05-20T12:00:00.000Z'));
    expect(await firstRowDate()).toBe('Completed May 20, 2026 • 2 days');
  });

  it('prints "Invalid Date" for an unparseable value (pre-existing)', async () => {
    mockState.progress = completedAt('not a date');
    expect(await firstRowDate()).toBe('Completed Invalid Date • 2 days');
  });

  // 23:30 UTC on 10 March is already 11 March in Tokyo; Chicago is 17:30 on
  // the 10th. The screen formats in the device zone.
  const LATE_UTC = '2026-03-10T23:30:00.000Z';
  it.each([
    ['UTC', 'Mar 10, 2026'],
    ['Asia/Tokyo', 'Mar 11, 2026'],
    ['America/Chicago', 'Mar 10, 2026'],
  ])('formats dates in the device zone (%s)', async (zone, expected) => {
    useZone(zone);
    mockState.progress = progressFixture({
      startedAt: ts(LATE_UTC),
      completedSteps: [{step: 1, completedAt: ts(LATE_UTC), durationDays: 2}],
    });
    const root = await render();
    expect(hasText(root, `Started: ${expected}`)).toBe(true);
    await press(root, HEADER(1));
    expect(hasText(root, `Completed ${expected} • 2 days`)).toBe(true);
  });

  // 05:30 UTC on 1 March is still 28 February in Chicago.
  it.each([
    ['UTC', 'Mar 1, 2026'],
    ['Asia/Tokyo', 'Mar 1, 2026'],
    ['America/Chicago', 'Feb 28, 2026'],
  ])('formats an early-UTC start in the device zone (%s)', async (zone, expected) => {
    useZone(zone);
    mockState.progress = progressFixture({
      startedAt: ts('2026-03-01T05:30:00.000Z'),
    });
    const root = await render();
    expect(hasText(root, `Started: ${expected}`)).toBe(true);
  });
});
