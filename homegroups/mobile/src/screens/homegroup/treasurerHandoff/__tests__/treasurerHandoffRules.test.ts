import {
  emptyMembersText,
  errorText,
  filterMembersByName,
  handoffMessage,
  isGroupTreasurer,
  memberDisplayName,
} from '../treasurerHandoffRules';
import type {Member} from '../treasurerHandoffRules';

const member = (id: string, displayName: string): Member => ({
  id,
  userId: `u-${id}`,
  displayName,
});

describe('isGroupTreasurer', () => {
  it('is true only when the uid is in treasurers', () => {
    expect(isGroupTreasurer({treasurers: ['a', 'b']}, 'b')).toBe(true);
    expect(isGroupTreasurer({treasurers: ['a']}, 'b')).toBe(false);
    expect(isGroupTreasurer({treasurers: []}, 'a')).toBe(false);
  });

  it('is false without a group or a treasurers list', () => {
    expect(isGroupTreasurer(undefined, 'a')).toBe(false);
    expect(isGroupTreasurer(null, 'a')).toBe(false);
    expect(isGroupTreasurer({}, 'a')).toBe(false);
  });

  it('looks up the empty string when there is no uid', () => {
    expect(isGroupTreasurer({treasurers: ['a']}, undefined)).toBe(false);
    expect(isGroupTreasurer({treasurers: ['']}, undefined)).toBe(true);
  });
});

describe('filterMembersByName', () => {
  const members = [member('1', 'Alpha'), member('2', 'beta'), member('3', 'ALPS')];

  it('returns the same list for an empty query', () => {
    expect(filterMembersByName(members, '')).toBe(members);
  });

  it('matches a case-insensitive substring, keeping order', () => {
    expect(filterMembersByName(members, 'alp').map(m => m.id)).toEqual([
      '1',
      '3',
    ]);
    expect(filterMembersByName(members, 'ET').map(m => m.id)).toEqual(['2']);
  });

  it('does not trim the query', () => {
    expect(filterMembersByName(members, ' alpha')).toEqual([]);
  });

  it('returns nothing when nothing matches', () => {
    expect(filterMembersByName(members, 'zzz')).toEqual([]);
  });
});

describe('memberDisplayName', () => {
  it('prefers the users displayName, then the member name, then a fallback', () => {
    expect(memberDisplayName({displayName: 'A'}, {name: 'B'})).toBe('A');
    expect(memberDisplayName({displayName: ''}, {name: 'B'})).toBe('B');
    expect(memberDisplayName(undefined, {name: 'B'})).toBe('B');
    expect(memberDisplayName(undefined, {})).toBe('Unknown Member');
    expect(memberDisplayName({}, {name: ''})).toBe('Unknown Member');
  });
});

describe('handoffMessage', () => {
  it('trims, and turns a blank message into undefined', () => {
    expect(handoffMessage('  hi there \n')).toBe('hi there');
    expect(handoffMessage('')).toBeUndefined();
    expect(handoffMessage('   \n\t')).toBeUndefined();
    expect(handoffMessage('0')).toBe('0');
  });
});

describe('errorText', () => {
  it('uses the error message, else the fallback', () => {
    expect(errorText(new Error('boom'), 'fallback')).toBe('boom');
    expect(errorText(new Error(''), 'fallback')).toBe('fallback');
    expect(errorText({}, 'fallback')).toBe('fallback');
  });
});

describe('emptyMembersText', () => {
  it('depends only on whether a search is typed', () => {
    expect(emptyMembersText('')).toBe('No other members in this group.');
    expect(emptyMembersText('x')).toBe(
      'No members found matching your search.',
    );
  });
});
