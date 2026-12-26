import {
  buildMemberPositions,
  calculateSobrietyYears,
  formatSobrietyDate,
  getInitials,
  membersWithPosition,
} from '../groupMembersRules';
import type {GroupMember, ServicePosition} from '../../../../types';

// Obviously fake members only: these fields are PII in the real app.
const member = (key: string, fields: Partial<GroupMember> = {}) =>
  ({
    id: `g1_u-${key}`,
    groupId: 'g1',
    userId: `u-${key}`,
    name: `Member ${key}`,
    joinedAt: new Date(0),
    ...fields,
  } as GroupMember);
const position = (id: string, holder?: string | null) =>
  ({
    id,
    groupId: 'g1',
    name: `Position ${id}`,
    currentHolderId: holder,
  } as ServicePosition);

const realLocaleDate = Date.prototype.toLocaleDateString;
const inZone = (timeZone: string) =>
  jest
    .spyOn(Date.prototype, 'toLocaleDateString')
    .mockImplementation(function (this: Date, locales, options) {
      return realLocaleDate.call(this, locales, {timeZone, ...options});
    });

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('calculateSobrietyYears', () => {
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date('2026-06-01T00:00:00.000Z'),
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    });
  });

  it.each([undefined, ''])('is null for %p', date => {
    expect(calculateSobrietyYears(date)).toBeNull();
  });

  it.each([
    ['2026-06-01T00:00:00.000Z', 0],
    ['2025-06-01T00:00:00.000Z', 0],
    ['2025-05-31T00:00:00.000Z', 1],
    ['2021-05-31T00:00:00.000Z', 5],
    ['2016-06-01T00:00:00.000Z', 9],
    ['2016-05-31T00:00:00.000Z', 10],
    ['2026-07-01T00:00:00.000Z', -1],
  ])('counts whole 365.25-day years since %s as %i', (date, years) => {
    expect(calculateSobrietyYears(date)).toBe(years);
  });

  it('is NaN for an unparseable date', () => {
    expect(calculateSobrietyYears('not a date')).toBeNaN();
  });
});

describe('formatSobrietyDate', () => {
  it.each([undefined, ''])('is "Not set" for %p', date => {
    expect(formatSobrietyDate(date)).toBe('Not set');
  });

  it('formats a long US date in the device zone', () => {
    inZone('Asia/Tokyo');
    expect(formatSobrietyDate('2020-03-14T20:00:00.000Z')).toBe(
      'March 15, 2020',
    );
  });

  it.each([
    ['UTC', 'March 15, 2020'],
    ['Asia/Tokyo', 'March 15, 2020'],
    ['America/Chicago', 'March 14, 2020'],
  ])('reads a date-only string as UTC midnight (%s: %s)', (zone, shown) => {
    inZone(zone);
    expect(formatSobrietyDate('2020-03-15')).toBe(shown);
  });

  it('returns "Invalid Date", not its own fallback, for garbage', () => {
    inZone('UTC');
    expect(formatSobrietyDate('not a date')).toBe('Invalid Date');
  });
});

describe('getInitials', () => {
  it.each([
    ['Alpha Bravo', 'AB'],
    ['alpha', 'A'],
    ['Alpha Middle Bravo', 'AB'],
    ['  alpha  bravo  ', 'AB'],
    ['', '?'],
    ['   ', ''],
  ])('%p -> %p', (name, initials) => {
    expect(getInitials(name)).toBe(initials);
  });
});

describe('buildMemberPositions', () => {
  it('keys every member, matching holders on the member document id', () => {
    const result = buildMemberPositions(
      [member('a'), member('b')],
      [
        position('p1', 'g1_u-a'),
        position('p2', 'u-b'),
        position('p3', null),
        position('p4', 'g1_u-a'),
      ],
    );

    expect(Object.keys(result)).toEqual(['g1_u-a', 'g1_u-b']);
    expect(result['g1_u-a'].map(p => p.id)).toEqual(['p1', 'p4']);
    expect(result['g1_u-b']).toEqual([]);
  });

  it('is empty for no members', () => {
    expect(buildMemberPositions([], [position('p1', 'g1_u-a')])).toEqual({});
  });
});

describe('membersWithPosition', () => {
  it('keeps members with a non-empty position, in order', () => {
    const list = [
      member('a', {position: 'GSR'}),
      member('b'),
      member('c', {position: ''}),
      member('d', {position: 'Secretary'}),
    ];

    expect(membersWithPosition(list).map(m => m.id)).toEqual([
      'g1_u-a',
      'g1_u-d',
    ]);
  });
});
