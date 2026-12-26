/**
 * MyRecoveryJourneyScreen: the gratitude journal card (count, last entry,
 * 12-week heatmap) and the highlights' entry count, including month-end,
 * leap-day, year-start and device-zone edges. Entry dates are made up.
 */
import {
  FILLED,
  GRATITUDE_PATH,
  filledCells,
  getOpLog,
  hasText,
  heatmapCells,
  render,
  seedGratitude,
  seedQuery,
  setClock,
  setUp,
  styleOf,
  texts,
} from '../../../__tests__/myRecoveryJourneyHarness';

setUp();

type Root = Awaited<ReturnType<typeof render>>;
const stat = (root: Root, label: string) =>
  texts(root)[texts(root).indexOf(label) - 1];
const entries = (root: Root) => stat(root, 'Entries this year');
const lastEntry = (root: Root) => stat(root, 'Last entry');

describe('entries this year', () => {
  it('counts distinct dates and shows the count in highlights too', async () => {
    seedGratitude('2026-02-01', '2026-03-15', '2026-03-15', '2026-06-01');

    const root = await render();

    expect(entries(root)).toBe('3');
    expect(hasText(root, 'Gratitude entries: 3 this year')).toBe(true);
  });

  it('ignores entries without a date and dates before this year', async () => {
    seedQuery(GRATITUDE_PATH, [{id: 'no-date', note: 'x'}]);
    seedGratitude('2025-12-31', '2026-01-01');

    const root = await render();

    expect(entries(root)).toBe('1');
  });
});

describe('last entry', () => {
  it('shows None with no entries', async () => {
    const root = await render();

    expect(lastEntry(root)).toBe('None');
  });

  it('shows the latest date when it is not today', async () => {
    seedGratitude('2026-06-14', '2026-02-01', '2026-06-15');

    const root = await render();

    expect(lastEntry(root)).toBe('2026-06-15');
  });

  it('shows today for an entry dated today', async () => {
    seedGratitude('2026-06-01', '2026-06-16');

    const root = await render();

    expect(lastEntry(root)).toBe('today');
  });
});

describe('the heatmap', () => {
  it('draws 84 cells in 12 columns of 7, empty without entries', async () => {
    const root = await render();

    const cells = heatmapCells(root);
    expect(cells).toHaveLength(84);
    const columns = root.findAll(
      n => n.type === 'View' && styleOf(n).flexDirection === 'column',
    );
    expect(columns.map(c => heatmapCells(c).length)).toEqual(
      Array.from({length: 12}, () => 7),
    );
    expect(styleOf(cells[0]).backgroundColor).toBe('#F5F5F5');
    expect(filledCells(root)).toEqual([]);
  });

  it('fills today last and 83 days ago first, and nothing older', async () => {
    seedGratitude('2026-06-16', '2026-06-15', '2026-03-25', '2026-03-24');

    const root = await render();

    expect(filledCells(root)).toEqual([0, 82, 83]);
    expect(styleOf(heatmapCells(root)[83]).backgroundColor).toBe(FILLED);
  });

  it('steps back across a month end', async () => {
    setClock('2026-03-01T12:00:00Z');
    seedGratitude('2026-02-28', '2026-03-01');

    const root = await render();

    expect(filledCells(root)).toEqual([82, 83]);
  });

  it('counts a leap day as its own cell', async () => {
    setClock('2024-03-01T12:00:00Z');
    seedGratitude('2024-02-28', '2024-02-29');

    const root = await render();

    expect(filledCells(root)).toEqual([81, 82]);
    expect(entries(root)).toBe('2');
  });

  it('steps back by calendar day across a DST change in Chicago', async () => {
    setClock('2026-03-09T00:30:00-05:00', 'America/Chicago');
    seedGratitude('2026-03-07', '2026-03-08', '2026-03-09');

    const root = await render();

    expect(filledCells(root)).toEqual([81, 82, 83]);
  });

  it('leaves last year empty in early January', async () => {
    setClock('2026-01-10T12:00:00Z');
    seedGratitude('2025-12-31', '2026-01-10');

    const root = await render();

    expect(filledCells(root)).toEqual([83]);
    expect(entries(root)).toBe('1');
  });
});

describe('in the device zone (entries are keyed by UTC date)', () => {
  it('fills the last cell and says today in UTC', async () => {
    setClock('2026-06-16T23:30:00Z');
    seedGratitude('2026-06-16');

    const root = await render();

    expect(filledCells(root)).toEqual([83]);
    expect(lastEntry(root)).toBe('today');
  });

  it("puts this morning's entry on yesterday's cell in Tokyo", async () => {
    setClock('2026-06-16T23:30:00Z', 'Asia/Tokyo');
    seedGratitude('2026-06-16');

    const root = await render();

    expect(filledCells(root)).toEqual([82]);
    expect(lastEntry(root)).toBe('today');
  });

  it("leaves tonight's entry off the heatmap in Chicago", async () => {
    setClock('2026-06-17T02:00:00Z', 'America/Chicago');
    seedGratitude('2026-06-17');

    const root = await render();

    expect(filledCells(root)).toEqual([]);
    expect(lastEntry(root)).toBe('today');
  });

  it('asks Tokyo for the new local year on 1 January, dropping UTC today', async () => {
    setClock('2025-12-31T23:30:00Z', 'Asia/Tokyo');
    seedGratitude('2025-12-31');

    const root = await render();

    expect(getOpLog()[2]).toEqual({
      op: 'getDocs',
      path: GRATITUDE_PATH,
      constraints: [['where', 'date', '>=', '2026-01-01']],
    });
    expect(entries(root)).toBe('0');
    expect(lastEntry(root)).toBe('None');
    expect(filledCells(root)).toEqual([]);
  });

  it('asks Chicago for the old local year on New Year’s Eve night', async () => {
    setClock('2026-01-01T03:00:00Z', 'America/Chicago');
    seedGratitude('2025-12-31', '2026-01-01');

    const root = await render();

    expect(getOpLog()[2].constraints).toEqual([
      ['where', 'date', '>=', '2025-01-01'],
    ]);
    expect(entries(root)).toBe('2');
    expect(lastEntry(root)).toBe('today');
    expect(filledCells(root)).toEqual([83]);
  });
});
