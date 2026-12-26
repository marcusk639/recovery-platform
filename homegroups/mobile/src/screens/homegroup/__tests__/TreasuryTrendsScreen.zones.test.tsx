/**
 * TreasuryTrendsScreen device-zone behaviour, pinned with a fixed clock and a
 * shimmed zone (Jest ignores process.env.TZ):
 * - the CSV export's range start: local midnight on the 1st, `periods` months
 *   back (x3 for quarterly), with JS month overflow on a 29th-31st;
 * - which month-end and year-end transactions that start lets through;
 * - the "Updated" time in the footer.
 * Every expected instant below is worked out by hand, not by the screen's code.
 */
import {
  answer,
  exportAndShare,
  getOpLog,
  hasText,
  pressID,
  pressStep,
  render,
  resetOpLog,
  result,
  seedQuery,
  setNow,
  setUp,
  Timestamp,
  pinZone,
} from '../../../__tests__/treasuryTrendsHarness';

setUp();

type Zone = 'UTC' | 'Asia/Tokyo' | 'America/Chicago';

async function rangeStart(
  zone: Zone,
  nowIso: string,
  opts: {quarterly?: boolean; steps?: number; seed?: () => void} = {},
) {
  setNow(nowIso);
  pinZone(zone);
  const tree = await render();
  if (opts.quarterly) {
    await pressID(tree.root, 'treasury-gran-quarterly');
  }
  for (let i = 0; i < Math.abs(opts.steps ?? 0); i++) {
    await pressStep(tree.root, (opts.steps ?? 0) < 0 ? 'left' : 'right');
  }
  resetOpLog();
  opts.seed?.();
  await pressID(tree.root, 'treasury-export-csv-btn');
  const [entry] = getOpLog();
  return (entry.constraints![1][3] as Date).toISOString();
}

const exportedIds = () =>
  (exportAndShare.mock.calls[0][0] as {id: string}[]).map(t => t.id);

const tx = (id: string, iso: string) => ({
  id,
  groupId: 'g1',
  type: 'income',
  amount: 1,
  category: 'Basket (fake)',
  createdAt: Timestamp.fromDate(new Date(iso)),
});

describe('one year-end instant from three zones (monthly, 6 periods)', () => {
  // 2027-01-01T05:30Z: still Dec 31 in Chicago, already Jan 1 in UTC and Tokyo.
  const NOW = '2027-01-01T05:30:00.000Z';

  it('UTC: 1 Jul 2026 00:00 UTC', async () => {
    expect(await rangeStart('UTC', NOW)).toBe('2026-07-01T00:00:00.000Z');
  });

  it('Tokyo: 1 Jul 2026 00:00 JST', async () => {
    expect(await rangeStart('Asia/Tokyo', NOW)).toBe(
      '2026-06-30T15:00:00.000Z',
    );
  });

  it('Chicago (Dec 31 locally): 1 Jul 2026 00:00 CDT', async () => {
    expect(await rangeStart('America/Chicago', NOW)).toBe(
      '2026-07-01T05:00:00.000Z',
    );
  });
});

describe('month-end overflow', () => {
  it('Tokyo, 31 Mar, 6 months: Sep 31 rolls to 1 Oct 2025, skipping September', async () => {
    expect(await rangeStart('Asia/Tokyo', '2026-03-31T00:00:00.000Z')).toBe(
      '2025-09-30T15:00:00.000Z',
    );
  });

  it('Tokyo, 15 Mar, 6 months: 1 Sep 2025', async () => {
    expect(await rangeStart('Asia/Tokyo', '2026-03-15T00:00:00.000Z')).toBe(
      '2025-08-31T15:00:00.000Z',
    );
  });

  it('Chicago, 31 May evening, 3 months: Feb 31 rolls to 1 Mar 2026 CST', async () => {
    expect(
      await rangeStart('America/Chicago', '2026-06-01T01:00:00.000Z', {
        steps: -3,
      }),
    ).toBe('2026-03-01T06:00:00.000Z');
  });

  it('UTC, same instant (already 1 Jun), 3 months: 1 Mar 2026 UTC', async () => {
    expect(
      await rangeStart('UTC', '2026-06-01T01:00:00.000Z', {steps: -3}),
    ).toBe('2026-03-01T00:00:00.000Z');
  });

  it('Chicago, 30 Dec, 4 months: 1 Aug 2026 CDT', async () => {
    expect(
      await rangeStart('America/Chicago', '2026-12-30T18:00:00.000Z', {
        steps: -2,
      }),
    ).toBe('2026-08-01T05:00:00.000Z');
  });
});

describe('quarterly ranges go back periods x 3 months, not to a quarter start', () => {
  it('Tokyo, New Year morning, 3 quarters: 1 Apr 2026 JST', async () => {
    expect(
      await rangeStart('Asia/Tokyo', '2026-12-31T23:00:00.000Z', {
        quarterly: true,
        steps: -3,
      }),
    ).toBe('2026-03-31T15:00:00.000Z');
  });

  it('UTC, same instant (still 31 Dec), 3 quarters: 1 Mar 2026 UTC', async () => {
    expect(
      await rangeStart('UTC', '2026-12-31T23:00:00.000Z', {
        quarterly: true,
        steps: -3,
      }),
    ).toBe('2026-03-01T00:00:00.000Z');
  });

  it('Chicago, 31 Aug, 6 quarters: Feb 31 2025 rolls to 1 Mar 2025 CST', async () => {
    expect(
      await rangeStart('America/Chicago', '2026-08-31T17:00:00.000Z', {
        quarterly: true,
      }),
    ).toBe('2025-03-01T06:00:00.000Z');
  });
});

describe('which boundary transactions the export includes', () => {
  it('Chicago year-end: drops 30 Jun 23:59:59 local, keeps 1 Jul 00:00 and New Year Eve', async () => {
    await rangeStart('America/Chicago', '2027-01-01T05:30:00.000Z', {
      seed: () =>
        seedQuery('transactions', [
          tx('jun30-late', '2026-07-01T04:59:59.999Z'),
          tx('jul1-midnight', '2026-07-01T05:00:00.000Z'),
          tx('dec31-late', '2027-01-01T05:29:00.000Z'),
          tx('after-now', '2027-01-01T06:00:00.000Z'),
        ]),
    });

    expect(exportedIds()).toEqual(['jul1-midnight', 'dec31-late', 'after-now']);
  });

  it('UTC, same instant: drops 30 Jun 23:59 UTC, keeps 30 Jun 23:59 Chicago', async () => {
    await rangeStart('UTC', '2027-01-01T05:30:00.000Z', {
      seed: () =>
        seedQuery('transactions', [
          tx('jun30-utc-late', '2026-06-30T23:59:59.999Z'),
          tx('jun30-chicago-late', '2026-07-01T04:59:59.999Z'),
        ]),
    });

    expect(exportedIds()).toEqual(['jun30-chicago-late']);
  });

  it('Tokyo month-end: skips all of September 2025, keeps 1 Oct 00:00 JST', async () => {
    await rangeStart('Asia/Tokyo', '2026-03-31T00:00:00.000Z', {
      seed: () =>
        seedQuery('transactions', [
          tx('sep15', '2025-09-15T03:00:00.000Z'),
          tx('sep30-late', '2025-09-30T14:59:59.999Z'),
          tx('oct1-midnight', '2025-09-30T15:00:00.000Z'),
          tx('mar31', '2026-03-30T16:00:00.000Z'),
        ]),
    });

    expect(exportedIds()).toEqual(['oct1-midnight', 'mar31']);
  });
});

describe('"Updated" footer time', () => {
  const COMPUTED = '2026-12-31T23:30:00.000Z';

  it.each([
    ['UTC', 'Updated 11:30 PM'],
    ['Asia/Tokyo', 'Updated 08:30 AM'],
    ['America/Chicago', 'Updated 05:30 PM'],
  ] as const)('%s shows %s', async (zone, text) => {
    pinZone(zone);
    answer(result({computedAt: COMPUTED}));
    const tree = await render();

    expect(hasText(tree.root, text)).toBe(true);
  });

  it('a missing computedAt reads "Invalid Date"', async () => {
    pinZone('UTC');
    answer(result({computedAt: undefined}));
    const tree = await render();

    expect(hasText(tree.root, 'Updated Invalid Date')).toBe(true);
  });
});
