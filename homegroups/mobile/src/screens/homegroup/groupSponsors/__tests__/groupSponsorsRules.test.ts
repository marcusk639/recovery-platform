import {
  availableSponsorsOf,
  CrossGroupSponsor,
  crossGroupSponsorsWithout,
  crossGroupSponsorToMember,
  hasActiveSponsorIn,
  isSponsorAvailable,
  requestFailureMessage,
  requestTargetGroupId,
  SponsorListItem,
  sponsorKey,
} from '../groupSponsorsRules';
import type {GroupMember} from '../../../../types';

const ME = 'u-me';

const member = (
  userId: string,
  fields: Partial<SponsorListItem> = {},
): SponsorListItem => ({
  id: `g1_${userId}`,
  groupId: 'g1',
  userId,
  name: `Test Sponsor ${userId}`,
  joinedAt: new Date(0),
  sponsorSettings: {isAvailable: true} as GroupMember['sponsorSettings'],
  ...fields,
});

const cross = (
  userId: string,
  groupId: string,
  fields: Partial<CrossGroupSponsor> = {},
): CrossGroupSponsor => ({
  userId,
  displayName: `Test Sponsor ${userId}`,
  isAvailable: true,
  groupId,
  groupName: `Test Group ${groupId}`,
  ...fields,
});

describe('crossGroupSponsorToMember', () => {
  it('keys the row by user id and carries the source group', () => {
    const row = crossGroupSponsorToMember(
      cross('x', 'g2', {
        bio: 'B',
        requirements: ['R'],
        photoUrl: 'https://example.test/x.png',
        sobrietyDate: '2020-01-01',
      }),
    );
    expect(row).toEqual({
      id: 'x',
      groupId: 'g2',
      userId: 'x',
      name: 'Test Sponsor x',
      photoUrl: 'https://example.test/x.png',
      sobrietyDate: '2020-01-01',
      showSobrietyDate: true,
      joinedAt: new Date(0),
      sponsorSettings: {isAvailable: true, bio: 'B', requirements: ['R']},
      _groupName: 'Test Group g2',
    });
  });

  it('turns null photo and date into undefined and hides sobriety', () => {
    const row = crossGroupSponsorToMember(
      cross('x', 'g2', {photoUrl: null, sobrietyDate: null}),
    );
    expect(row.photoUrl).toBeUndefined();
    expect(row.sobrietyDate).toBeUndefined();
    expect(row.showSobrietyDate).toBe(false);
  });

  it('marks every row available, whatever the server said', () => {
    const row = crossGroupSponsorToMember(
      cross('x', 'g2', {isAvailable: false}),
    );
    expect(row.sponsorSettings?.isAvailable).toBe(true);
  });
});

describe('hasActiveSponsorIn', () => {
  const s = (fields = {}) => ({
    groupId: 'g1',
    sponseeId: ME,
    status: 'active',
    ...fields,
  });

  it('is true for my active sponsorship in the group', () => {
    expect(hasActiveSponsorIn([s()], 'g1', ME)).toBe(true);
  });

  it.each([
    ['another group', {groupId: 'g2'}],
    ['another sponsee', {sponseeId: 'u-x'}],
    ['a pending one', {status: 'pending'}],
  ])('is false for %s', (_label, fields) => {
    expect(hasActiveSponsorIn([s(fields)], 'g1', ME)).toBe(false);
  });

  it('is false for an empty list', () => {
    expect(hasActiveSponsorIn([], 'g1', ME)).toBe(false);
  });
});

describe('isSponsorAvailable', () => {
  it.each([
    [undefined, false],
    [{}, false],
    [{isAvailable: false}, false],
    [{isAvailable: true}, true],
  ])('%j -> %s', (settings, expected) => {
    expect(
      isSponsorAvailable(settings as GroupMember['sponsorSettings']),
    ).toBe(expected);
  });
});

describe('availableSponsorsOf', () => {
  it('keeps available members other than me, in order', () => {
    const list = [
      member('a'),
      member(ME),
      member('b', {sponsorSettings: undefined}),
      member('c'),
    ];
    expect(availableSponsorsOf(list, ME).map(m => m.userId)).toEqual([
      'a',
      'c',
    ]);
  });

  it('keeps everyone available when there is no uid', () => {
    expect(
      availableSponsorsOf([member(ME)], undefined).map(m => m.userId),
    ).toEqual([ME]);
  });
});

describe('crossGroupSponsorsWithout', () => {
  it('drops my rows only', () => {
    expect(
      crossGroupSponsorsWithout(
        [cross('x', 'g2'), cross(ME, 'g2'), cross(ME, 'g3')],
        ME,
      ).map(s => s.userId),
    ).toEqual(['x']);
  });
});

describe('requestTargetGroupId', () => {
  const list = [cross('x', 'g2'), cross('x', 'g3'), cross('y', 'g4')];

  it('uses the route group in This Group mode', () => {
    const row = crossGroupSponsorToMember(list[0]);
    expect(requestTargetGroupId('this_group', row, list, 'g1')).toBe('g1');
  });

  it('uses the first listed group of that user in My Groups mode', () => {
    const row = crossGroupSponsorToMember(list[1]);
    expect(requestTargetGroupId('my_groups', row, list, 'g1')).toBe('g2');
    expect(
      requestTargetGroupId(
        'my_groups',
        crossGroupSponsorToMember(list[2]),
        list,
        'g1',
      ),
    ).toBe('g4');
  });

  it('falls back to the route group without a group name or a match', () => {
    expect(
      requestTargetGroupId(
        'my_groups',
        member('x', {_groupName: ''}),
        list,
        'g1',
      ),
    ).toBe('g1');
    expect(
      requestTargetGroupId(
        'my_groups',
        member('z', {_groupName: 'Test Group g9'}),
        list,
        'g1',
      ),
    ).toBe('g1');
  });
});

describe('requestFailureMessage', () => {
  const FALLBACK = 'Failed to send sponsorship request. Please try again.';
  it.each([
    ['Test reason', 'Test reason'],
    ['', ''],
    [new Error('Test error'), 'Test error'],
    [{message: ''}, FALLBACK],
    [{}, FALLBACK],
    [null, FALLBACK],
    [undefined, FALLBACK],
  ])('%p -> %p', (error, expected) => {
    expect(requestFailureMessage(error)).toBe(expected);
  });
});

describe('sponsorKey', () => {
  it('joins id and group name, blank when there is none', () => {
    expect(sponsorKey(member('a', {_groupName: 'G'}))).toBe('g1_a-G');
    expect(sponsorKey(member('a'))).toBe('g1_a-');
  });
});
