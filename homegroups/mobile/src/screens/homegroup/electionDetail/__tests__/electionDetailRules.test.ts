import type {ElectionDocument} from '../../../../types/schema';
import {
  activeNominees,
  isGroupAdmin,
  isNominee,
  myVoteFor,
  statusBadge,
  voteShare,
} from '../electionDetailRules';

const nominee = (userId: string, withdrawn?: boolean) =>
  ({userId, displayName: 'Nominee', nominatedBy: userId, withdrawn} as any);
const election = (fields: Partial<ElectionDocument> = {}) =>
  ({nominees: [], votes: {}, ...fields} as ElectionDocument);
const result = (fields: Record<string, unknown> = {}) =>
  ({
    winnerId: 'a',
    winnerName: 'Nominee',
    counts: {a: 2, b: 1},
    totalVotes: 3,
    totalEligible: 5,
    tied: false,
    ...fields,
  } as NonNullable<ElectionDocument['result']>);

describe('isGroupAdmin', () => {
  it('is true only when the uid is in admins', () => {
    expect(isGroupAdmin({admins: ['me']}, 'me')).toBe(true);
    expect(isGroupAdmin({admins: ['other']}, 'me')).toBe(false);
  });

  it('is false without a group or an admins list', () => {
    expect(isGroupAdmin(undefined, 'me')).toBe(false);
    expect(isGroupAdmin({}, 'me')).toBe(false);
  });

  it('looks up "" for a signed-out user', () => {
    expect(isGroupAdmin({admins: ['']}, undefined)).toBe(true);
    expect(isGroupAdmin({admins: ['me']}, undefined)).toBe(false);
  });
});

describe('statusBadge', () => {
  it.each([
    ['nominations_open', '#2196F3', 'NOMINATIONS'],
    ['voting_open', '#4CAF50', 'VOTING'],
    ['closed', '#9E9E9E', 'CLOSED'],
    ['anything', '#9E9E9E', 'CLOSED'],
  ])('%s -> %s %s', (status, color, label) => {
    expect(statusBadge(status)).toEqual({color, label});
  });
});

describe('activeNominees / isNominee', () => {
  it('drops withdrawn nominees and keeps order', () => {
    const e = election({
      nominees: [nominee('a'), nominee('b', true), nominee('c', false)],
    });
    expect(activeNominees(e).map(n => n.userId)).toEqual(['a', 'c']);
  });

  it('treats missing nominees as none', () => {
    expect(activeNominees({} as ElectionDocument)).toEqual([]);
  });

  it('finds a uid among the given nominees', () => {
    expect(isNominee([nominee('a')], 'a')).toBe(true);
    expect(isNominee([nominee('a')], 'b')).toBe(false);
    expect(isNominee([nominee('a')], undefined)).toBe(false);
  });
});

describe('myVoteFor', () => {
  it('returns the signed-in user vote, or undefined', () => {
    const e = election({votes: {me: 'a', other: 'b'}});
    expect(myVoteFor(e, {uid: 'me'})).toBe('a');
    expect(myVoteFor(e, {uid: 'nobody'})).toBeUndefined();
    expect(myVoteFor(e, null)).toBeUndefined();
  });

  it('treats a missing votes map as no vote', () => {
    expect(myVoteFor({} as ElectionDocument, {uid: 'me'})).toBeUndefined();
  });
});

describe('voteShare', () => {
  it('rounds the share of the total', () => {
    expect(voteShare(result(), 'a')).toEqual({count: 2, pct: 67});
    expect(voteShare(result(), 'b')).toEqual({count: 1, pct: 33});
  });

  it('rounds half up', () => {
    expect(voteShare(result({counts: {a: 1}, totalVotes: 8}), 'a')).toEqual({
      count: 1,
      pct: 13,
    });
  });

  it('counts a missing nominee as 0', () => {
    expect(voteShare(result(), 'zz')).toEqual({count: 0, pct: 0});
  });

  it('divides by 1 when nobody voted', () => {
    expect(voteShare(result({counts: {}, totalVotes: 0}), 'a')).toEqual({
      count: 0,
      pct: 0,
    });
    expect(voteShare(result({counts: {a: 2}, totalVotes: 0}), 'a')).toEqual({
      count: 2,
      pct: 200,
    });
  });

  it('handles a missing result', () => {
    expect(voteShare(undefined, 'a')).toEqual({count: 0, pct: 0});
  });
});
