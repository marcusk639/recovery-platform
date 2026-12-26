/**
 * MySponsorshipsScreen: what each of the four sections renders, their order,
 * name and date fallbacks, and date formatting in a non-UTC zone.
 */
import {
  ME,
  has,
  iconNames,
  render,
  requestDoc,
  resetState,
  setUp,
  sponsorshipDoc,
  texts,
} from '../../../__tests__/mySponsorshipsHarness';

setUp();

// Dates are shown in the device's zone. 02:00 UTC on Jan 15 is still Jan 14
// in Los Angeles, so a UTC/local mix-up shows the wrong day.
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
const EARLY_UTC = new Date('2026-01-15T02:00:00Z');
const LATER = new Date('2026-03-03T20:00:00Z');

const userImages = (root: any) =>
  root.findAll((n: any) => n.type === 'UserImage').map((n: any) => n.props);

describe('Sponsorship Requests (sent to me)', () => {
  it('shows a badge count and a card per request with name, date and message', async () => {
    resetState({
      requestsToMe: [
        requestDoc('r1', 'g1', {
          sponseeId: 'u2',
          sponseeName: 'Sponsee One',
          sponsorId: ME,
          message: 'Fake hello',
          createdAt: EARLY_UTC,
        }),
        requestDoc('r2', 'g2', {
          sponseeId: 'u3',
          sponseeName: 'Sponsee Two',
          createdAt: LATER,
        }),
      ],
    });
    const tree = await render();
    const all = texts(tree.root);
    expect(all).toContain('Sponsorship Requests');
    expect(all).toContain('2');
    expect(all).toContain('Sponsee One');
    expect(all).toContain('Requested Jan 14, 2026');
    expect(all).toContain('Sponsee Two');
    expect(all).toContain('Requested Mar 3, 2026');
    expect(all.filter(t => t === 'Message:')).toHaveLength(1);
    expect(all).toContain('Fake hello');
    expect(all.filter(t => t === 'Accept')).toHaveLength(2);
    expect(all.filter(t => t === 'Decline')).toHaveLength(2);
    expect(iconNames(tree.root)).toContain('account-clock');
    expect(userImages(tree.root)).toEqual([
      expect.objectContaining({displayName: 'Sponsee One'}),
      expect.objectContaining({displayName: 'Sponsee Two'}),
    ]);
    expect(userImages(tree.root)[0].photoUrl).toBeUndefined();
  });

  it('counts a single request as 1', async () => {
    resetState({requestsToMe: [requestDoc('r1', 'g1', {sponseeId: 'u2'})]});
    const tree = await render();
    expect(texts(tree.root)).toContain('1');
  });

  it.each([
    ['empty', ''],
    ['missing', undefined],
  ])('hides the message box when the message is %s', async (_l, message) => {
    resetState({
      requestsToMe: [requestDoc('r1', 'g1', {sponseeId: 'u2', message})],
    });
    const tree = await render();
    expect(texts(tree.root)).not.toContain('Message:');
  });

  it("falls back to 'Unknown' and today's date", async () => {
    jest.useFakeTimers({
      now: new Date('2026-06-01T19:00:00Z'),
      doNotFake: [
        'setImmediate',
        'nextTick',
        'queueMicrotask',
        'setTimeout',
        'clearTimeout',
        'setInterval',
        'clearInterval',
      ],
    });
    try {
      resetState({requestsToMe: [requestDoc('r1', 'g1', {sponseeId: 'u2'})]});
      const tree = await render();
      expect(texts(tree.root)).toContain('Unknown');
      expect(texts(tree.root)).toContain('Requested Jun 1, 2026');
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('My Pending Requests (sent by me)', () => {
  it('shows a waiting card per request with its sent date and no names', async () => {
    resetState({
      requestsFromMe: [
        requestDoc('r1', 'g1', {
          sponseeId: ME,
          sponsorId: 'u5',
          sponseeName: 'Me Myself',
          createdAt: EARLY_UTC,
        }),
        requestDoc('r2', 'g2', {sponseeId: ME, createdAt: LATER}),
      ],
    });
    const tree = await render();
    const all = texts(tree.root);
    expect(all).toContain('My Pending Requests');
    expect(all.filter(t => t === 'Waiting for response...')).toHaveLength(2);
    expect(all).toContain('Sent Jan 14, 2026');
    expect(all).toContain('Sent Mar 3, 2026');
    expect(all).not.toContain('Me Myself');
    expect(all).not.toContain('Sponsorship Requests');
    expect(iconNames(tree.root)).toEqual(
      expect.arrayContaining(['send-clock', 'clock-outline']),
    );
    expect(userImages(tree.root)).toEqual([]);
  });
});

describe('My Sponsor (I am the sponsee)', () => {
  it('shows the sponsor with photo, start date and both actions', async () => {
    resetState({
      asSponsee: [
        sponsorshipDoc('sp1', {
          groupId: 'g1',
          sponsorId: 'u7',
          sponsorName: 'Sponsor Two',
          sponsorPhotoURL: 'https://example.invalid/s.png',
          sponseeId: ME,
          sponseePhotoURL: 'https://example.invalid/me.png',
          startDate: EARLY_UTC,
        }),
      ],
    });
    const tree = await render();
    const all = texts(tree.root);
    expect(all).toContain('My Sponsor');
    expect(all).toContain('Sponsor Two');
    expect(all).toContain('Since Jan 14, 2026');
    expect(all).toContain('Message');
    expect(all).toContain('End');
    expect(userImages(tree.root)).toEqual([
      expect.objectContaining({
        displayName: 'Sponsor Two',
        photoUrl: 'https://example.invalid/s.png',
      }),
    ]);
    expect(iconNames(tree.root)).toEqual(
      expect.arrayContaining([
        'account-supervisor',
        'message-text',
        'account-remove',
      ]),
    );
  });

  it("falls back to 'Unknown' for a nameless sponsor", async () => {
    resetState({
      asSponsee: [
        sponsorshipDoc('sp1', {groupId: 'g1', sponsorId: 'u7', sponseeId: ME}),
      ],
    });
    const tree = await render();
    expect(texts(tree.root)).toContain('Unknown');
  });
});

describe('My Sponsees (I am the sponsor)', () => {
  it('titles the section with the count and shows each sponsee', async () => {
    resetState({
      asSponsor: [
        sponsorshipDoc('sp1', {
          groupId: 'g1',
          sponsorId: ME,
          sponsorPhotoURL: 'https://example.invalid/me.png',
          sponseeId: 'u2',
          sponseeName: 'Sponsee One',
          sponseePhotoURL: 'https://example.invalid/1.png',
          startDate: EARLY_UTC,
        }),
        sponsorshipDoc('sp2', {
          groupId: 'g2',
          sponsorId: ME,
          sponseeId: 'u3',
          startDate: LATER,
        }),
      ],
    });
    const tree = await render();
    const all = texts(tree.root);
    expect(all).toContain('My Sponsees (2)');
    expect(all).toContain('Sponsee One');
    expect(all).toContain('Unknown');
    expect(all).toContain('Since Jan 14, 2026');
    expect(all).toContain('Since Mar 3, 2026');
    expect(all.filter(t => t === 'Message')).toHaveLength(2);
    expect(all.filter(t => t === 'End')).toHaveLength(2);
    expect(all).not.toContain('My Sponsor');
    expect(iconNames(tree.root)).toContain('account-group');
    expect(userImages(tree.root)).toEqual([
      expect.objectContaining({
        displayName: 'Sponsee One',
        photoUrl: 'https://example.invalid/1.png',
      }),
      expect.objectContaining({displayName: 'Unknown', photoUrl: undefined}),
    ]);
  });

  it('counts a single sponsee as (1)', async () => {
    resetState({
      asSponsor: [
        sponsorshipDoc('sp1', {groupId: 'g1', sponsorId: ME, sponseeId: 'u2'}),
      ],
    });
    const tree = await render();
    expect(texts(tree.root)).toContain('My Sponsees (1)');
  });
});

describe('layout', () => {
  it('orders the sections requests, pending, sponsor, sponsees, then the footer', async () => {
    resetState({
      asSponsor: [
        sponsorshipDoc('sp1', {groupId: 'g1', sponsorId: ME, sponseeId: 'u2'}),
      ],
      asSponsee: [
        sponsorshipDoc('sp2', {groupId: 'g1', sponsorId: 'u7', sponseeId: ME}),
      ],
      requestsToMe: [requestDoc('r1', 'g1', {sponseeId: 'u3'})],
      requestsFromMe: [requestDoc('r2', 'g2', {sponseeId: ME})],
    });
    const tree = await render();
    const all = texts(tree.root);
    const order = [
      'Sponsorship Requests',
      'My Pending Requests',
      'My Sponsor',
      'My Sponsees (1)',
      'You are not currently available to sponsor',
    ].map(t => all.indexOf(t));
    expect(order.every(i => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(has(tree.root, 'my-sponsorships-list')).toBe(true);
    expect(has(tree.root, 'my-sponsorships-empty')).toBe(false);
  });

  it('omits a section whose list is empty', async () => {
    resetState({
      asSponsee: [
        sponsorshipDoc('sp2', {groupId: 'g1', sponsorId: 'u7', sponseeId: ME}),
      ],
    });
    const tree = await render();
    const all = texts(tree.root);
    expect(all).not.toContain('Sponsorship Requests');
    expect(all).not.toContain('My Pending Requests');
    expect(all.some(t => t.startsWith('My Sponsees'))).toBe(false);
  });
});
