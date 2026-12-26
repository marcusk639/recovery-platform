import {
  byTestID,
  recent,
  render,
  seedMilestones,
  setUp,
  texts,
  textsIn,
  useZone,
} from '../../../__tests__/groupMilestonesHarness';

setUp();

async function chipTexts(fields: Record<string, unknown>) {
  seedMilestones({recent: [recent(fields)]});
  const root = await render();
  return textsIn(root, 'recent-chip-0');
}

describe('GroupMilestonesScreen — recent chips', () => {
  it('shows name — label, then the chip date', async () => {
    useZone('UTC');
    expect(await chipTexts({days: 90})).toEqual([
      '🏅',
      'Test Member A — 90 Days',
      'Jan 15, 2026',
    ]);
  });

  it.each([
    [364, 'Test Member A — 364 Days'],
    [365, 'Test Member A — 1 Year'],
    [730, 'Test Member A — 2 Years'],
    [0, 'Test Member A — 0 Days'],
  ])('labels a %i-day chip "%s"', async (days, text) => {
    expect((await chipTexts({days}))[1]).toBe(text);
  });

  it('shows the notes under the date when there are any', async () => {
    useZone('UTC');
    expect(await chipTexts({notes: 'Fake ceremony note'})).toEqual([
      '🏅',
      'Test Member A — 30 Days',
      'Jan 15, 2026',
      'Fake ceremony note',
    ]);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
  ])('shows no notes line when notes are %s', async (_label, notes) => {
    expect(await chipTexts({notes})).toHaveLength(3);
  });

  it('keeps the server order and numbers the rows from 0', async () => {
    seedMilestones({
      recent: [
        recent({displayName: 'Test Member C', days: 60}),
        recent({displayName: 'Test Member A', days: 30}),
        recent({displayName: 'Test Member B', days: 365}),
      ],
    });
    const root = await render();
    expect(texts(root).filter(t => t.startsWith('Test Member'))).toEqual([
      'Test Member C — 60 Days',
      'Test Member A — 30 Days',
      'Test Member B — 1 Year',
    ]);
    expect(byTestID(root, 'recent-chip-2')).toHaveLength(1);
    expect(byTestID(root, 'recent-chip-3')).toHaveLength(0);
  });

  it('renders two chips for the same member and time (keys stay unique)', async () => {
    seedMilestones({recent: [recent(), recent()]});
    const root = await render();
    expect(byTestID(root, 'recent-chip-0')).toHaveLength(1);
    expect(byTestID(root, 'recent-chip-1')).toHaveLength(1);
  });
});

describe('GroupMilestonesScreen — chip dates in the device zone', () => {
  const dateOf = async (chipGivenAt: string) =>
    (await chipTexts({chipGivenAt}))[2];

  it('formats in the device zone, east of UTC (next day)', async () => {
    useZone('Asia/Tokyo');
    expect(await dateOf('2026-01-31T20:00:00.000Z')).toBe('Feb 1, 2026');
  });

  it('formats in the device zone, west of UTC (previous day)', async () => {
    useZone('America/Los_Angeles');
    expect(await dateOf('2026-02-01T05:00:00.000Z')).toBe('Jan 31, 2026');
  });

  it.each([
    ['UTC', '2028-02-29T12:00:00.000Z', 'Feb 29, 2028'],
    ['Asia/Tokyo', '2028-02-28T20:00:00.000Z', 'Feb 29, 2028'],
    ['Asia/Tokyo', '2028-02-29T20:00:00.000Z', 'Mar 1, 2028'],
    ['America/Los_Angeles', '2028-03-01T05:00:00.000Z', 'Feb 29, 2028'],
    ['America/New_York', '2026-12-31T23:30:00.000Z', 'Dec 31, 2026'],
    ['Pacific/Auckland', '2026-12-31T23:30:00.000Z', 'Jan 1, 2027'],
  ])('in %s shows %s as %s', async (zone, iso, text) => {
    useZone(zone);
    expect(await dateOf(iso)).toBe(text);
  });
});
