/**
 * GroupMembersScreen: the Service Positions header section, built from each
 * member's own `position` field, and its sobriety-years count.
 */
import {
  member,
  mockState,
  render,
  setUp,
} from '../../../__tests__/groupMembersHarness';
import {
  freezeNow,
  hasText,
  texts,
  useZone,
} from '../../../__tests__/groupMembersQueries';

setUp();
afterEach(() => jest.useRealTimers());

/** Texts between the section title and "All Members". */
async function sectionTexts() {
  const tree = await render();
  const all = texts(tree.root);
  const start = all.indexOf('Service Positions');
  return start < 0 ? null : all.slice(start, all.indexOf('All Members'));
}

describe('the Service Positions section', () => {
  it('is absent when no member has a position', async () => {
    mockState.members = [member('a'), member('b')];

    expect(await sectionTexts()).toBeNull();
  });

  it('is absent for an empty position', async () => {
    mockState.members = [member('a', {position: ''})];

    expect(await sectionTexts()).toBeNull();
  });

  it('lists each member with a position, in member order', async () => {
    mockState.members = [
      member('a', {position: 'Secretary'}),
      member('b'),
      member('c', {position: 'GSR'}),
    ];

    expect(await sectionTexts()).toEqual([
      'Service Positions',
      'Secretary',
      'Member a',
      'GSR',
      'Member c',
    ]);
  });

  it('ignores the service-positions collection', async () => {
    mockState.members = [member('a')];
    mockState.positions = [
      {id: 'p1', groupId: 'g1', name: 'Treasurer', currentHolderId: 'g1_u-a'},
    ];

    expect(await sectionTexts()).toBeNull();
  });

  it('sits between the votes button and All Members', async () => {
    mockState.members = [member('a', {position: 'GSR'})];
    const tree = await render();
    const all = texts(tree.root);

    expect(all.indexOf('View Admin Removal Votes')).toBeLessThan(
      all.indexOf('Service Positions'),
    );
    expect(all.indexOf('Service Positions')).toBeLessThan(
      all.indexOf('All Members'),
    );
  });
});

describe('sobriety years in the section', () => {
  beforeEach(() => {
    freezeNow('2026-06-01T00:00:00.000Z');
    useZone('UTC');
  });

  const yearsFor = async (sobrietyDate: string | undefined, show = true) => {
    mockState.members = [
      member('a', {position: 'GSR', sobrietyDate, showSobrietyDate: show}),
    ];
    const section = await sectionTexts();
    return section?.filter(t => t.endsWith(' years')) ?? [];
  };

  it('counts whole 365.25-day years', async () => {
    expect(await yearsFor('2021-05-31T00:00:00.000Z')).toEqual(['5 years']);
  });

  it('shows 0 years for a date under a year ago', async () => {
    expect(await yearsFor('2026-01-01T00:00:00.000Z')).toEqual(['0 years']);
  });

  it('shows 0 years for today', async () => {
    expect(await yearsFor('2026-06-01T00:00:00.000Z')).toEqual(['0 years']);
  });

  it('still shows 9 years on the tenth anniversary itself', async () => {
    expect(await yearsFor('2016-06-01T00:00:00.000Z')).toEqual(['9 years']);
  });

  it('shows 10 years from the day after the tenth anniversary', async () => {
    expect(await yearsFor('2016-05-31T00:00:00.000Z')).toEqual(['10 years']);
  });

  it('shows 1 years (plural) at exactly one average year', async () => {
    const oneYearAgo = new Date(
      Date.parse('2026-06-01T00:00:00.000Z') - 365.25 * 24 * 60 * 60 * 1000,
    ).toISOString();

    expect(await yearsFor(oneYearAgo)).toEqual(['1 years']);
  });

  it('shows -1 years for a date in the future', async () => {
    expect(await yearsFor('2026-07-01T00:00:00.000Z')).toEqual(['-1 years']);
  });

  it('shows NaN years for an unparseable date', async () => {
    expect(await yearsFor('not a date')).toEqual(['NaN years']);
  });

  it.each([false, undefined, 'true', 1])(
    'is hidden when showSobrietyDate is %p',
    async show => {
      mockState.members = [
        member('a', {
          position: 'GSR',
          sobrietyDate: '2021-05-31T00:00:00.000Z',
          showSobrietyDate: show,
        }),
      ];

      expect(await sectionTexts()).toEqual([
        'Service Positions',
        'GSR',
        'Member a',
      ]);
    },
  );

  it.each([undefined, ''])('is hidden for a %p date', async date => {
    expect(await yearsFor(date)).toEqual([]);
  });

  it('does not depend on the device zone', async () => {
    useZone('America/Chicago');
    expect(await yearsFor('2021-05-31')).toEqual(['5 years']);
  });

  it('the row below shows the full date, not years', async () => {
    mockState.members = [
      member('a', {
        position: 'GSR',
        sobrietyDate: '2021-05-31T12:00:00.000Z',
        showSobrietyDate: true,
      }),
    ];
    const tree = await render();

    expect(hasText(tree.root, 'May 31, 2021')).toBe(true);
    expect(hasText(tree.root, '5 years')).toBe(true);
  });
});
