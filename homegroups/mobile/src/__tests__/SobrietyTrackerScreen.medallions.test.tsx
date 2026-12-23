import {
  advance,
  byTestID,
  flat,
  iconNames,
  medallionChip,
  medallionScrolls,
  one,
  press,
  render,
  setUp,
  startedAgo,
  texts,
  WINDOW_WIDTH,
  withStartDate,
} from './sobrietyTrackerHarness';

// The horizontal medallion row: one chip per milestone, earned ones pressable
// and ticked, the rest locked, and the row scrolled to the current one.
setUp();

const KEYS = [
  '1day',
  '30days',
  '60days',
  '90days',
  '6months',
  '1year',
  '18months',
  '2years',
  '3years',
  '4years',
  '5years',
];
const LABELS = [
  ['24 Hours', '1 Days'],
  ['30 Days', '30 Days'],
  ['60 Days', '60 Days'],
  ['90 Days', '90 Days'],
  ['6 Months', '180 Days'],
  ['1 Year', '365 Days'],
  ['18 Months', '545 Days'],
  ['2 Years', '730 Days'],
  ['3 Years', '1095 Days'],
  ['4 Years', '1460 Days'],
  ['5 Years', '1825 Days'],
];
const COLORS = [
  '#CD7F32',
  '#CD7F32',
  '#C0C0C0',
  '#C0C0C0',
  '#FFD700',
  '#FFD700',
  '#FFD700',
  '#B9F2FF',
  '#B9F2FF',
  '#E5E4E2',
  '#50C878',
];

type Root = Awaited<ReturnType<typeof render>>;

const medallion = (root: Root, key: string) =>
  one(root, `sobriety-medallion-${key}`);

describe('SobrietyTrackerScreen medallions', () => {
  it('lists every milestone in order with its label, days and colour', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();

    const row = one(root, 'sobriety-medallion-scrollview');
    const ids = row
      .findAll(n => n !== row && typeof n.type === 'string' && n.props.testID)
      .map(n => n.props.testID);
    expect(ids).toEqual(KEYS.map(k => `sobriety-medallion-${k}`));
    KEYS.forEach((key, i) => {
      expect(texts(medallion(root, key))).toEqual(LABELS[i]);
      expect(flat(medallionChip(root, key)).backgroundColor).toBe(COLORS[i]);
    });
  });

  it('ticks earned medallions and locks the rest', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();

    KEYS.forEach((key, i) => {
      const earned = i <= 3;
      const m = medallion(root, key);
      expect(iconNames(m)).toEqual([earned ? 'check-circle' : 'lock']);
      expect(m.props.accessibilityState?.disabled).toBe(!earned);
      expect(flat(medallionChip(root, key)).opacity).toBe(
        earned ? undefined : 0.6,
      );
    });
  });

  it('highlights only the current milestone', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();

    KEYS.forEach((key, i) => {
      const style = flat(medallionChip(root, key));
      const current = i === 3;
      expect(style).toMatchObject({
        borderColor: current ? '#FFFFFF' : '#BDBDBD',
        shadowColor: current ? '#FFFFFF' : COLORS[i],
        elevation: current ? 10 : 5,
        shadowOpacity: current ? 0.5 : 0.2,
        shadowRadius: current ? 8 : 4,
        shadowOffset: {width: 0, height: current ? 4 : 2},
        transform: [{scale: 1}],
      });
    });
  });

  it('before the first day locks every medallion but marks 24 Hours current', async () => {
    withStartDate(startedAgo(0, 1));
    const root = await render();

    expect(iconNames(one(root, 'sobriety-medallion-scrollview'))).toEqual(
      KEYS.map(() => 'lock'),
    );
    expect(flat(medallionChip(root, '1day')).borderColor).toBe('#FFFFFF');
  });
});

// A medallion is earned ON its milestone day (days >= milestone), not after.
describe('SobrietyTrackerScreen milestone-day boundary', () => {
  const expectEarned = (root: Root, key: string) => {
    const m = medallion(root, key);
    expect(iconNames(m)).toEqual(['check-circle']);
    expect(m.props.accessibilityState?.disabled).toBe(false);
    expect(flat(medallionChip(root, key)).opacity).toBeUndefined();
  };
  const expectLocked = (root: Root, key: string) => {
    const m = medallion(root, key);
    expect(iconNames(m)).toEqual(['lock']);
    expect(m.props.accessibilityState?.disabled).toBe(true);
    expect(flat(medallionChip(root, key)).opacity).toBe(0.6);
  };

  it.each([
    [1, 0],
    [30, 1],
    [90, 3],
    [365, 5],
  ])(
    'on day %s its medallion is earned and current, the next is locked',
    async (days, index) => {
      withStartDate(startedAgo(days, 2));
      const root = await render();

      expectEarned(root, KEYS[index]);
      expectLocked(root, KEYS[index + 1]);
      expect(flat(medallionChip(root, KEYS[index])).borderColor).toBe(
        '#FFFFFF',
      );
      expect(texts(one(root, 'sobriety-progress-section'))[1]).toBe(
        LABELS[index][0],
      );
    },
  );

  it.each([
    [29, 1],
    [89, 3],
    [364, 5],
  ])(
    'on day %s the next medallion is still locked and is the one to go',
    async (days, index) => {
      const [label] = LABELS[index];
      withStartDate(startedAgo(days, 2));
      const root = await render();

      expectLocked(root, KEYS[index]);
      expectEarned(root, KEYS[index - 1]);
      expect(flat(medallionChip(root, KEYS[index - 1])).borderColor).toBe(
        '#FFFFFF',
      );
      expect(flat(medallionChip(root, KEYS[index])).borderColor).toBe(
        '#BDBDBD',
      );
      expect(texts(one(root, 'sobriety-progress-section'))).toEqual([
        'Progress to Next Milestone',
        LABELS[index - 1][0],
        label,
        '1 days to go!',
      ]);
      expect(texts(root)).toContain(`${label} - ${days + 1} days`);
    },
  );
});

describe('SobrietyTrackerScreen medallion scrolling', () => {
  it('scrolls to the current medallion 300ms after loading', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();

    await advance(299);
    expect(medallionScrolls(root)).toEqual([]);
    await advance(1);
    expect(medallionScrolls(root)).toEqual([
      [{x: 3 * WINDOW_WIDTH * 0.5, animated: true}],
    ]);
  });

  it('pressing an earned medallion scrolls to it at once', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();
    await advance(300);

    await press(root, 'sobriety-medallion-30days');
    await press(root, 'sobriety-medallion-1day');

    expect(medallionScrolls(root).slice(1)).toEqual([
      [{x: 1 * WINDOW_WIDTH * 0.5, animated: true}],
      [{x: 0, animated: true}],
    ]);
  });

  it('pressing a locked medallion does nothing', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();
    await advance(300);

    await press(root, 'sobriety-medallion-1year');

    expect(medallionScrolls(root)).toHaveLength(1);
  });

  it('snaps the row to half-screen steps', async () => {
    withStartDate(startedAgo(100, 1));
    const root = await render();

    const [row] = byTestID(root, 'sobriety-medallion-scrollview');
    expect(row.props).toMatchObject({
      horizontal: true,
      showsHorizontalScrollIndicator: false,
      snapToInterval: WINDOW_WIDTH * 0.5,
      decelerationRate: 'fast',
    });
  });
});
