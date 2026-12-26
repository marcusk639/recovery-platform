import {ConscienceVoteDocument} from '../../../../types/schema';
import {useZone} from '../../../../__tests__/groupConscienceQueries';
import {
  formatVoteDate,
  isConscienceAdmin,
  optionTally,
  splitVotes,
} from '../groupConscienceRules';

afterEach(() => jest.restoreAllMocks());

describe('isConscienceAdmin', () => {
  it('is true only for a uid in the admins list', () => {
    expect(isConscienceAdmin({admins: ['a', 'b']}, 'b')).toBe(true);
    expect(isConscienceAdmin({admins: ['a']}, 'b')).toBe(false);
  });

  it('is false with no group, no admins list or an empty list', () => {
    expect(isConscienceAdmin(undefined, 'a')).toBe(false);
    expect(isConscienceAdmin({}, 'a')).toBe(false);
    expect(isConscienceAdmin({admins: []}, 'a')).toBe(false);
  });

  it('matches a missing uid against an empty-string admin', () => {
    expect(isConscienceAdmin({admins: ['a']}, undefined)).toBe(false);
    expect(isConscienceAdmin({admins: ['']}, undefined)).toBe(true);
    expect(isConscienceAdmin({admins: ['']}, '')).toBe(true);
  });
});

describe('formatVoteDate', () => {
  const iso = '2026-03-01T02:30:00Z';

  it('formats Timestamps, Dates, millis and strings in the device zone', () => {
    useZone('America/Chicago');
    const want = 'Feb 28, 2026 8:30 PM';
    expect(formatVoteDate({toDate: () => new Date(iso)})).toBe(want);
    expect(formatVoteDate(new Date(iso))).toBe(want);
    expect(formatVoteDate(Date.parse(iso))).toBe(want);
    expect(formatVoteDate(iso)).toBe(want);
  });

  it('follows the zone it runs in', () => {
    useZone('Asia/Tokyo');
    expect(formatVoteDate(iso)).toBe('Mar 1, 2026 11:30 AM');
  });

  it('shows the Unix epoch for null', () => {
    useZone('UTC');
    expect(formatVoteDate(null)).toBe('Jan 1, 1970 12:00 AM');
  });

  it("returns 'Unknown date' for anything unparseable", () => {
    expect(formatVoteDate(undefined)).toBe('Unknown date');
    expect(formatVoteDate('nope')).toBe('Unknown date');
    expect(formatVoteDate({seconds: 1})).toBe('Unknown date');
    expect(
      formatVoteDate({
        toDate: () => {
          throw new Error('bad');
        },
      }),
    ).toBe('Unknown date');
  });
});

describe('splitVotes', () => {
  const v = (id: string, status: string) =>
    ({id, status}) as unknown as ConscienceVoteDocument;

  it('splits by status in order and drops other statuses', () => {
    const {openVotes, closedVotes} = splitVotes([
      v('o2', 'open'),
      v('c1', 'closed'),
      v('d1', 'draft'),
      v('o1', 'open'),
    ]);
    expect(openVotes.map(x => x.id)).toEqual(['o2', 'o1']);
    expect(closedVotes.map(x => x.id)).toEqual(['c1']);
  });

  it('returns two empty lists for no votes', () => {
    expect(splitVotes([])).toEqual({openVotes: [], closedVotes: []});
  });
});

describe('optionTally', () => {
  const result = (counts: Record<string, number>, totalVotes: number) => ({
    counts,
    totalVotes,
    totalEligible: 10,
    quorumMet: true,
  });

  it('rounds the share of totalVotes', () => {
    expect(optionTally(result({Yes: 2}, 3), 'Yes')).toEqual({count: 2, pct: 67});
    expect(optionTally(result({Yes: 1}, 3), 'Yes')).toEqual({count: 1, pct: 33});
    expect(optionTally(result({Yes: 1}, 8), 'Yes')).toEqual({count: 1, pct: 13});
    expect(optionTally(result({Yes: 4}, 4), 'Yes')).toEqual({
      count: 4,
      pct: 100,
    });
  });

  it('counts a missing option as zero', () => {
    expect(optionTally(result({}, 3), 'No')).toEqual({count: 0, pct: 0});
  });

  it('divides by 1 when totalVotes is 0', () => {
    expect(optionTally(result({}, 0), 'Yes')).toEqual({count: 0, pct: 0});
    expect(optionTally(result({Yes: 2}, 0), 'Yes')).toEqual({
      count: 2,
      pct: 200,
    });
  });
});
