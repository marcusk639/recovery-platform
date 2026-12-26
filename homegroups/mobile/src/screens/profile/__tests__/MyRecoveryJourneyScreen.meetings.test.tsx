/**
 * MyRecoveryJourneyScreen: meetings attended this year, the six-month chart
 * and the check-in streak. Attendance instants are made up.
 */
import {Dimensions} from 'react-native';
import {
  hasText,
  ofType,
  render,
  seedAttendance,
  seedUser,
  setClock,
  setUp,
  texts,
} from '../../../__tests__/myRecoveryJourneyHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;
const bars = (root: Root) => ofType(root, 'VictoryBar')[0]?.props.data;
const meetingCount = (root: Root) =>
  texts(root)[texts(root).indexOf('This year') - 1];
const tick = (root: Root) => ofType(root, 'VictoryAxis')[0].props.tickFormat;
const months = (labels: string[], counts: number[]) =>
  labels.map((x, i) => ({x, y: counts[i]}));
const H1 = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'];

describe('meetings this year', () => {
  it('counts every attendance record the query returns', async () => {
    seedAttendance(
      '2026-01-05T18:00:00Z',
      '2026-03-02T18:00:00Z',
      '2026-03-09T18:00:00Z',
      '2026-06-15T18:00:00Z',
    );

    const root = await render();

    expect(meetingCount(root)).toBe('4');
  });

  it('leaves out attendance before 1 January', async () => {
    seedAttendance('2025-12-31T23:59:59Z', '2026-01-01T00:00:00Z');

    const root = await render();

    expect(meetingCount(root)).toBe('1');
  });

  it('buckets the last six months, oldest first, into the bar chart', async () => {
    seedAttendance(
      '2026-01-31T23:00:00Z',
      '2026-02-01T00:00:00Z',
      '2026-02-14T12:00:00Z',
      '2026-06-16T09:00:00Z',
    );

    const root = await render();

    expect(bars(root)).toEqual(months(H1, [1, 2, 0, 0, 0, 1]));
    expect(hasText(root, 'No meeting attendance data yet.')).toBe(false);
  });

  it('draws the chart at the screen width less 48, 160 high', async () => {
    seedAttendance('2026-06-01T12:00:00Z');

    const root = await render();

    const chart = ofType(root, 'VictoryChart')[0];
    expect(chart.props.width).toBe(Dimensions.get('window').width - 48);
    expect(chart.props.height).toBe(160);
    expect(chart.props.theme).toEqual({name: 'material'});
    expect(chart.props.domainPadding).toEqual({x: 20});
    const bar = ofType(root, 'VictoryBar')[0];
    expect(bar.props.style).toEqual({data: {fill: '#388E3C'}});
    expect(bar.props.animate).toEqual({duration: 400});
    const [x, y] = ofType(root, 'VictoryAxis');
    expect(x.props.dependentAxis).toBeUndefined();
    expect(x.props.style).toEqual({
      tickLabels: {fontSize: 10, fill: '#757575'},
      grid: {stroke: 'none'},
    });
    expect(y.props.dependentAxis).toBe(true);
    expect(y.props.style).toEqual({
      tickLabels: {fontSize: 10, fill: '#757575'},
      grid: {stroke: '#F0F0F0'},
    });
  });

  it('shows the empty message, not the chart, for this year before the window', async () => {
    setClock('2026-12-10T12:00:00Z');
    seedAttendance('2026-02-10T12:00:00Z');

    const root = await render();

    expect(meetingCount(root)).toBe('1');
    expect(ofType(root, 'VictoryChart')).toHaveLength(0);
    expect(hasText(root, 'No meeting attendance data yet.')).toBe(true);
  });

  it('spans the year boundary in January, with last year left empty', async () => {
    setClock('2026-01-20T12:00:00Z');
    seedAttendance('2025-11-10T12:00:00Z', '2026-01-05T12:00:00Z');

    const root = await render();

    expect(meetingCount(root)).toBe('1');
    expect(bars(root)).toEqual(
      months(
        ['2025-08', '2025-09', '2025-10', '2025-11', '2025-12', '2026-01'],
        [0, 0, 0, 0, 0, 1],
      ),
    );
  });

  it.each([
    ['UTC', [0, 0, 0, 0, 1, 0]],
    ['America/Chicago', [0, 0, 0, 0, 1, 0]],
    ['Asia/Tokyo', [0, 0, 0, 0, 0, 1]],
  ])('buckets by the device month (%s)', async (zone, counts) => {
    setClock('2026-06-16T15:00:00Z', zone);
    seedAttendance('2026-05-31T20:00:00Z');

    const root = await render();

    expect(bars(root)).toEqual(months(H1, counts));
  });

  it('counts a meeting after local midnight on 1 January in Tokyo', async () => {
    setClock('2025-12-31T18:00:00Z', 'Asia/Tokyo');
    seedAttendance('2025-12-31T14:59:59Z', '2025-12-31T16:00:00Z');

    const root = await render();

    expect(meetingCount(root)).toBe('1');
    expect(bars(root)?.[5]).toEqual({x: '2026-01', y: 1});
  });
});

describe('month tick labels', () => {
  const NAMES = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');

  it.each(['UTC', 'Asia/Tokyo', 'America/Chicago'])(
    'names every month by its short English name (%s)',
    async zone => {
      setClock('2026-06-16T15:00:00Z', zone);
      seedAttendance('2026-06-01T12:00:00Z');

      const root = await render();

      const format = tick(root);
      expect(
        NAMES.map((_, i) => format(`2026-${String(i + 1).padStart(2, '0')}`)),
      ).toEqual(NAMES);
      expect(format('2024-02')).toBe('Feb');
    },
  );
});

describe('check-in streak', () => {
  it('shows the current and longest streak, and the longest again in highlights', async () => {
    seedUser({checkInStreak: {currentStreak: 4, longestStreak: 9}});

    const root = await render();

    expect(hasText(root, 'Current streak: 4 days')).toBe(true);
    expect(hasText(root, 'Longest: 9 days')).toBe(true);
    expect(hasText(root, 'Longest streak: 9 days')).toBe(true);
  });

  it('shows 0 for a missing side of the streak', async () => {
    seedUser({checkInStreak: {longestStreak: 3}});

    const root = await render();

    expect(hasText(root, 'Current streak: 0 days')).toBe(true);
    expect(hasText(root, 'Longest: 3 days')).toBe(true);
  });

  it('shows 0 for a null streak', async () => {
    seedUser({checkInStreak: null});

    const root = await render();

    expect(hasText(root, 'Current streak: 0 days')).toBe(true);
    expect(hasText(root, 'Longest streak: 0 days')).toBe(true);
  });
});
