/**
 * GroupConscienceScreen: the opened/closed dates, formatted in the device's
 * zone as 'MMM d, yyyy h:mm a'. Zones are pinned with useZone because Jest
 * ignores process.env.TZ set inside a spec. Anything unparseable shows
 * 'Unknown date'; a null date shows the Unix epoch.
 */
import {
  closedVote,
  mockState,
  openVote,
  render,
  setUp,
  ts,
} from '../../../__tests__/groupConscienceHarness';
import {textsIn, useZone} from '../../../__tests__/groupConscienceQueries';

setUp();

const openedText = async (openedAt: unknown) => {
  mockState.votes = [openVote({openedAt})];
  const tree = await render();
  return textsIn(tree.root, 'vote-v1')[1];
};

const closedText = async (closedAt: unknown) => {
  mockState.votes = [closedVote({closedAt})];
  const tree = await render();
  return textsIn(tree.root, 'vote-closed-c1')[1];
};

const ZONES: [string, Record<string, string>][] = [
  [
    'UTC',
    {
      winter: 'Mar 1, 2026 2:30 AM',
      summer: 'Jul 4, 2026 3:05 AM',
      dstDay: 'Mar 8, 2026 3:45 PM',
      midnight: 'Jan 1, 2026 12:00 AM',
      noon: 'Jan 1, 2026 12:00 PM',
      epoch: 'Jan 1, 1970 12:00 AM',
    },
  ],
  [
    'America/Chicago',
    {
      winter: 'Feb 28, 2026 8:30 PM',
      summer: 'Jul 3, 2026 10:05 PM',
      dstDay: 'Mar 8, 2026 10:45 AM',
      midnight: 'Dec 31, 2025 6:00 PM',
      noon: 'Jan 1, 2026 6:00 AM',
      epoch: 'Dec 31, 1969 6:00 PM',
    },
  ],
  [
    'Asia/Tokyo',
    {
      winter: 'Mar 1, 2026 11:30 AM',
      summer: 'Jul 4, 2026 12:05 PM',
      dstDay: 'Mar 9, 2026 12:45 AM',
      midnight: 'Jan 1, 2026 9:00 AM',
      noon: 'Jan 1, 2026 9:00 PM',
      epoch: 'Jan 1, 1970 9:00 AM',
    },
  ],
  [
    'Asia/Kolkata',
    {
      winter: 'Mar 1, 2026 8:00 AM',
      summer: 'Jul 4, 2026 8:35 AM',
      dstDay: 'Mar 8, 2026 9:15 PM',
      midnight: 'Jan 1, 2026 5:30 AM',
      noon: 'Jan 1, 2026 5:30 PM',
      epoch: 'Jan 1, 1970 5:30 AM',
    },
  ],
];

describe.each(ZONES)('in %s', (zone, want) => {
  beforeEach(() => useZone(zone));

  it('formats a Firestore Timestamp opening date in local time', async () => {
    expect(await openedText(ts('2026-03-01T02:30:00Z'))).toBe(want.winter);
  });

  it('formats a summer (DST) opening date', async () => {
    expect(await openedText(ts('2026-07-04T03:05:00Z'))).toBe(want.summer);
  });

  it('formats the closing date on a US DST-change day', async () => {
    expect(await closedText(ts('2026-03-08T15:45:00Z'))).toBe(want.dstDay);
  });

  it('formats midnight UTC on a 12-hour clock', async () => {
    expect(await openedText(ts('2026-01-01T00:00:00Z'))).toBe(want.midnight);
  });

  it('formats noon UTC', async () => {
    expect(await openedText(ts('2026-01-01T12:00:00Z'))).toBe(want.noon);
  });

  it('accepts a Date', async () => {
    const iso = '2026-03-01T02:30:00Z';
    expect(await openedText(new Date(iso))).toBe(want.winter);
  });

  it('accepts epoch millis', async () => {
    expect(await openedText(Date.parse('2026-07-04T03:05:00Z'))).toBe(
      want.summer,
    );
  });

  it('accepts an ISO string', async () => {
    expect(await openedText('2026-03-08T15:45:00Z')).toBe(want.dstDay);
  });

  it('shows the Unix epoch for a null date', async () => {
    expect(await openedText(null)).toBe(want.epoch);
  });
});

describe('unparseable dates', () => {
  beforeEach(() => useZone('America/Chicago'));

  it.each([
    ['undefined', undefined],
    ['a non-date string', 'not a date'],
    ['a plain {seconds} object', {seconds: 1772332200, nanoseconds: 0}],
    ['a toDate that returns an invalid Date', {toDate: () => new Date('x')}],
  ])('shows "Unknown date" for %s', async (_label, openedAt) => {
    expect(await openedText(openedAt)).toBe('Unknown date');
  });

  it('shows "Unknown date" when toDate throws', async () => {
    const openedAt = {
      toDate: () => {
        throw new Error('bad timestamp');
      },
    };
    expect(await openedText(openedAt)).toBe('Unknown date');
  });

  it('shows "Unknown date" for an invalid closing date', async () => {
    expect(await closedText('garbage')).toBe('Unknown date');
  });
});
