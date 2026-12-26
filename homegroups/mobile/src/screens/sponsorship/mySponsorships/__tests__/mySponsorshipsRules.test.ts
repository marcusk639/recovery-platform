import {
  formatSponsorshipDate,
  groupIdFromPath,
  otherPersonName,
  requestErrorMessage,
  toRequestFromMe,
  toRequestToMe,
  toSponseeRelationship,
  toSponsorRelationship,
} from '../mySponsorshipsRules';

// formatSponsorshipDate uses the device zone: 02:00 UTC on Jan 15 is Jan 14
// in Los Angeles.
// Jest's sandbox ignores process.env.TZ, so the zone is put into
// toLocaleDateString, the only local-time call the dates go through.
const realToLocaleDateString = Date.prototype.toLocaleDateString;
beforeEach(() => {
  jest
    .spyOn(Date.prototype, 'toLocaleDateString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return realToLocaleDateString.call(this, locales, {
        timeZone: 'America/Los_Angeles',
        ...options,
      });
    });
});

const ts = (d: Date) => ({toDate: () => d});
const START = new Date('2026-01-15T02:00:00Z');

describe('toSponsorRelationship (I am the sponsor)', () => {
  it('maps the doc and keeps the sponsee photo only', () => {
    expect(
      toSponsorRelationship('sp1', {
        groupId: 'g1',
        sponsorId: 'me',
        sponsorName: 'Sponsor Fake',
        sponsorPhotoURL: 'x',
        sponseeId: 'u2',
        sponseeName: 'Sponsee Fake',
        sponseePhotoURL: 'y',
        groupName: 'ignored',
        startDate: ts(START),
      }),
    ).toEqual({
      id: 'sp1',
      groupId: 'g1',
      sponsorId: 'me',
      sponsorName: 'Sponsor Fake',
      sponseeId: 'u2',
      sponseeName: 'Sponsee Fake',
      sponseePhotoURL: 'y',
      status: 'active',
      startDate: START,
    });
  });

  it("falls back to 'You', 'Unknown' and now", () => {
    const before = Date.now();
    const r = toSponsorRelationship('sp1', {});
    expect(r.sponsorName).toBe('You');
    expect(r.sponseeName).toBe('Unknown');
    expect(r.startDate.getTime()).toBeGreaterThanOrEqual(before);
  });
});

describe('toSponseeRelationship (I am the sponsee)', () => {
  it('maps the doc and keeps the sponsor photo only', () => {
    expect(
      toSponseeRelationship('sp2', {
        groupId: 'g1',
        sponsorId: 'u7',
        sponsorName: 'Sponsor Fake',
        sponsorPhotoURL: 'x',
        sponseeId: 'me',
        sponseePhotoURL: 'y',
        startDate: ts(START),
      }),
    ).toEqual({
      id: 'sp2',
      groupId: 'g1',
      sponsorId: 'u7',
      sponsorName: 'Sponsor Fake',
      sponsorPhotoURL: 'x',
      sponseeId: 'me',
      sponseeName: 'You',
      status: 'active',
      startDate: START,
    });
  });

  it("falls back to 'Unknown' for the sponsor", () => {
    expect(toSponseeRelationship('sp2', {}).sponsorName).toBe('Unknown');
  });
});

describe('groupIdFromPath', () => {
  it.each([
    ['groups/g1/sponsorshipRequests/r1', 'g1'],
    ['a/b/groups/g2/sponsorshipRequests/r1', 'g2'],
    ['sponsorshipRequests/r1', 'sponsorshipRequests'],
    ['groups', undefined],
  ])('%s -> %s', (path, groupId) => {
    expect(groupIdFromPath(path)).toBe(groupId);
  });
});

describe('requests', () => {
  it('maps a request to me, defaulting the sponsor to me', () => {
    expect(
      toRequestToMe(
        'r1',
        'groups/g1/sponsorshipRequests/r1',
        {sponseeId: 'u2', status: 'pending', createdAt: ts(START)},
        'me',
      ),
    ).toEqual({
      id: 'r1',
      sponseeId: 'u2',
      sponseeName: 'Unknown',
      sponsorId: 'me',
      message: '',
      status: 'pending',
      createdAt: START,
      groupId: 'g1',
    });
  });

  it('keeps a stored sponsorId and message on a request to me', () => {
    const r = toRequestToMe(
      'r1',
      'groups/g1/x/r1',
      {sponsorId: 'u9', message: 'Fake hi', sponseeName: 'Fake'},
      'me',
    );
    expect([r.sponsorId, r.message, r.sponseeName]).toEqual([
      'u9',
      'Fake hi',
      'Fake',
    ]);
  });

  it("maps a request I sent, defaulting my name to 'You'", () => {
    expect(
      toRequestFromMe('r2', 'groups/g3/sponsorshipRequests/r2', {
        sponseeId: 'me',
        sponsorId: 'u4',
        status: 'pending',
        createdAt: ts(START),
      }),
    ).toEqual({
      id: 'r2',
      sponseeId: 'me',
      sponseeName: 'You',
      sponsorId: 'u4',
      message: '',
      status: 'pending',
      createdAt: START,
      groupId: 'g3',
    });
  });
});

describe('formatSponsorshipDate', () => {
  it('formats in the device zone as "Mon D, YYYY"', () => {
    expect(formatSponsorshipDate(START)).toBe('Jan 14, 2026');
    // 07:59 UTC on Jan 1 is still 23:59 on Dec 31 in Los Angeles.
    expect(formatSponsorshipDate(new Date('2027-01-01T07:59:00Z'))).toBe(
      'Dec 31, 2026',
    );
  });
});

describe('requestErrorMessage', () => {
  it.each([
    ['a string', 'Nope', 'Nope'],
    ['an empty string', '', ''],
    ['an Error', new Error('Bad'), 'Bad'],
    ['an Error with no message', new Error(''), 'fallback'],
    ['null', null, 'fallback'],
    ['undefined', undefined, 'fallback'],
  ])('%s', (_l, error, shown) => {
    expect(requestErrorMessage(error, 'fallback')).toBe(shown);
  });
});

describe('otherPersonName', () => {
  const s = {
    id: 's',
    groupId: 'g',
    sponsorId: 'a',
    sponsorName: 'Sponsor Fake',
    sponseeId: 'b',
    sponseeName: 'Sponsee Fake',
    status: 'active' as const,
    startDate: START,
  };
  it('is the sponsee when I am the sponsor, else the sponsor', () => {
    expect(otherPersonName(s, true)).toBe('Sponsee Fake');
    expect(otherPersonName(s, false)).toBe('Sponsor Fake');
  });
});
