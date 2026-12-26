/**
 * MyRecoveryJourneyScreen: the sobriety day count, "Sober since" and the
 * milestone chips, including anniversary, month-end, leap-day and DST edges.
 * Dates are made up.
 */
import {
  achieved,
  hasText,
  milestones,
  ofType,
  render,
  seedUser,
  setClock,
  setUp,
  styleOf,
  textNode,
  texts,
  ts,
} from '../../../__tests__/myRecoveryJourneyHarness';

setUp();

const DAY = 24 * 60 * 60 * 1000;
const NOW = '2026-06-16T15:00:00Z';
const before = (ms: number) => new Date(Date.parse(NOW) - ms).toISOString();
const ALL = ['30d', '60d', '90d', '180d', '1yr', '2yr', '3yr'];

const daysText = (root: Awaited<ReturnType<typeof render>>) =>
  texts(root).find(t => t.endsWith(' Days'));
const soberSince = (root: Awaited<ReturnType<typeof render>>) =>
  texts(root).filter(t => t.startsWith('Sober since'));

describe('the day count', () => {
  it('counts whole days since a Timestamp start', async () => {
    seedUser({sobrietyStartDate: ts(before(100 * DAY))});

    const root = await render();

    expect(daysText(root)).toBe('100 Days');
    expect(achieved(root)).toEqual(['30d', '60d', '90d']);
  });

  it('accepts an ISO string start', async () => {
    seedUser({sobrietyStartDate: before(45 * DAY)});

    const root = await render();

    expect(daysText(root)).toBe('45 Days');
    expect(achieved(root)).toEqual(['30d']);
  });

  it('accepts a millisecond start', async () => {
    seedUser({sobrietyStartDate: Date.parse(before(2 * DAY))});

    const root = await render();

    expect(daysText(root)).toBe('2 Days');
  });

  it('floors a partial day', async () => {
    seedUser({sobrietyStartDate: ts(before(30 * DAY - 60 * 1000))});

    const root = await render();

    expect(daysText(root)).toBe('29 Days');
    expect(achieved(root)).toEqual([]);
  });

  it('shows 0 for a start that is now', async () => {
    seedUser({sobrietyStartDate: ts(NOW)});

    const root = await render();

    expect(daysText(root)).toBe('0 Days');
  });

  it('clamps a future start to 0 but still shows the date', async () => {
    seedUser({sobrietyStartDate: ts('2026-07-01T12:00:00Z')});

    const root = await render();

    expect(daysText(root)).toBe('0 Days');
    expect(soberSince(root)).toEqual(['Sober since July 1, 2026']);
    expect(achieved(root)).toEqual([]);
  });

  it('shows NaN for an unparseable start string', async () => {
    seedUser({sobrietyStartDate: 'not a date'});

    const root = await render();

    expect(daysText(root)).toBe('NaN Days');
    expect(soberSince(root)).toEqual(['Sober since Invalid Date']);
    expect(achieved(root)).toEqual([]);
  });

  it.each([null, '', 0])('treats a start of %p as none', async value => {
    seedUser({sobrietyStartDate: value});

    const root = await render();

    expect(daysText(root)).toBe('0 Days');
    expect(soberSince(root)).toEqual([]);
  });
});

describe('milestone thresholds', () => {
  it.each([
    [30, ALL.slice(0, 1)],
    [60, ALL.slice(0, 2)],
    [90, ALL.slice(0, 3)],
    [180, ALL.slice(0, 4)],
    [365, ALL.slice(0, 5)],
    [730, ALL.slice(0, 6)],
    [1095, ALL],
  ])('reaches the %i-day chip on that day', async (days, on) => {
    seedUser({sobrietyStartDate: ts(before(days * DAY))});
    const root = await render();
    expect(achieved(root)).toEqual(on);
    expect(daysText(root)).toBe(`${days} Days`);
  });

  it.each([30, 60, 90, 180, 365, 730, 1095])(
    'has one chip fewer a millisecond before %i days',
    async days => {
      seedUser({sobrietyStartDate: ts(before(days * DAY - 1))});
      const root = await render();
      expect(achieved(root)).toEqual(ALL.slice(0, ALL.indexOf(achievedLabel(days))));
    },
  );

  it('renders all seven chips in order with a check only when reached', async () => {
    seedUser({sobrietyStartDate: ts(before(200 * DAY))});

    const root = await render();

    expect(milestones(root)).toEqual(
      ALL.map((label, i) => ({label, done: i < 4, check: i < 4})),
    );
    const check = ofType(root, 'Icon').find(n => n.props.name === 'check')!;
    expect(check.props).toMatchObject({size: 12, color: '#FFFFFF'});
    expect(styleOf(check)).toEqual({marginRight: 2});
    expect(styleOf(textNode(root, '30d')).color).toBe('#FFFFFF');
    expect(styleOf(textNode(root, '1yr')).color).toBe('#90CAF9');
  });
});

function achievedLabel(days: number) {
  return ALL[[30, 60, 90, 180, 365, 730, 1095].indexOf(days)];
}

describe('anniversaries and calendar edges', () => {
  const CHICAGO = 'America/Chicago';
  const START = '2025-03-10T00:00:00-05:00';

  it.each([
    ['the day before', '2026-03-09T12:00:00-05:00', '364 Days', false],
    ['the day of', '2026-03-10T00:00:00-05:00', '365 Days', true],
    ['the day after', '2026-03-11T08:00:00-05:00', '366 Days', true],
  ])('counts %s a first anniversary in Chicago', async (_n, now, days, yr) => {
    setClock(now, CHICAGO);
    seedUser({sobrietyStartDate: ts(START)});

    const root = await render();

    expect(daysText(root)).toBe(days);
    expect(achieved(root).includes('1yr')).toBe(yr);
    expect(soberSince(root)).toEqual(['Sober since March 10, 2025']);
  });

  it.each([
    ['28 February', '2025-02-28T12:00:00Z', '365 Days'],
    ['1 March', '2025-03-01T12:00:00Z', '366 Days'],
  ])('counts a leap-day start on %s of the next year', async (_n, now, days) => {
    setClock(now);
    seedUser({sobrietyStartDate: ts('2024-02-29T00:00:00Z')});

    const root = await render();

    expect(daysText(root)).toBe(days);
    expect(achieved(root).includes('1yr')).toBe(true);
    expect(soberSince(root)).toEqual(['Sober since February 29, 2024']);
  });

  it('counts across a month end', async () => {
    setClock('2026-03-02T00:00:00Z');
    seedUser({sobrietyStartDate: ts('2026-01-31T00:00:00Z')});

    const root = await render();

    expect(daysText(root)).toBe('30 Days');
    expect(achieved(root)).toEqual(['30d']);
    expect(soberSince(root)).toEqual(['Sober since January 31, 2026']);
  });

  it('counts elapsed 24-hour days, so a spring-forward month is one short', async () => {
    setClock('2026-03-31T00:00:00-05:00', CHICAGO);
    seedUser({sobrietyStartDate: ts('2026-03-01T00:00:00-06:00')});

    const root = await render();

    expect(daysText(root)).toBe('29 Days');
    expect(achieved(root)).toEqual([]);
  });

  it.each([
    ['UTC', 'Sober since March 9, 2025'],
    ['Asia/Tokyo', 'Sober since March 10, 2025'],
    ['America/Chicago', 'Sober since March 9, 2025'],
  ])('formats the start date in the device zone (%s)', async (zone, text) => {
    setClock(NOW, zone);
    seedUser({sobrietyStartDate: ts('2025-03-09T23:30:00Z')});

    const root = await render();

    expect(hasText(root, text)).toBe(true);
  });
});
