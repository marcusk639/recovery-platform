/**
 * GroupMembersScreen: each member row (avatar, name, Admin badge, service
 * position badges, sobriety date) and where pressing it goes.
 */
import {
  logger,
  member,
  mockNavigate,
  mockState,
  render,
  setUp,
  act,
} from '../../../__tests__/groupMembersHarness';
import {
  byTestID,
  has,
  pressID,
  textsIn,
  useZone,
} from '../../../__tests__/groupMembersQueries';

setUp();

const row = 'group-member-item-g1_u-a';
const rowTexts = async (fields: Parameters<typeof member>[1]) => {
  mockState.members = [member('a', fields)];
  const tree = await render();
  return textsIn(tree.root, row);
};

describe('rows', () => {
  it('renders one row per member, in store order, keyed by member id', async () => {
    mockState.members = [member('b'), member('a'), member('c')];
    const tree = await render();
    const ids = tree.root
      .findAll(
        n =>
          typeof n.type === 'string' &&
          /^group-member-item-/.test(n.props.testID ?? ''),
      )
      .map(n => n.props.testID);

    expect(ids).toEqual([
      'group-member-item-g1_u-b',
      'group-member-item-g1_u-a',
      'group-member-item-g1_u-c',
    ]);
  });

  it('opens the member details with the member document id', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    await pressID(tree.root, row);

    expect(mockNavigate).toHaveBeenCalledWith('GroupMemberDetails', {
      groupId: 'g1',
      memberId: 'g1_u-a',
    });
  });

  it('shows the name', async () => {
    expect(await rowTexts({name: 'Member Alpha'})).toContain('Member Alpha');
  });
});

describe('the avatar', () => {
  it.each([
    ['Alpha Bravo', 'AB'],
    ['alpha bravo', 'AB'],
    ['alpha', 'A'],
    ['Alpha Middle Bravo', 'AB'],
    ['  alpha  bravo  ', 'AB'],
    ['', '?'],
    ['   ', ''],
  ])('shows initials for %p as %p', async (name, initials) => {
    const all = await rowTexts({name});

    expect(all[0]).toBe(initials);
  });

  it('shows the photo instead of initials when there is one', async () => {
    mockState.members = [
      member('a', {name: 'Alpha Bravo', photoUrl: 'https://img.test/a.png'}),
    ];
    const tree = await render();
    const [image] = byTestID(tree.root, row)[0].findAll(
      n => n.type === 'Image',
    );

    expect(image.props.source).toEqual({uri: 'https://img.test/a.png'});
    expect(textsIn(tree.root, row)).not.toContain('AB');
  });

  it('logs a fixed message, without the member, when the photo fails', async () => {
    mockState.members = [member('a', {photoUrl: 'https://img.test/a.png'})];
    const tree = await render();
    const [image] = byTestID(tree.root, row)[0].findAll(
      n => n.type === 'Image',
    );
    await act(async () => {
      image.props.onError();
    });

    expect(logger.debug).toHaveBeenCalledTimes(1);
    expect(logger.debug).toHaveBeenCalledWith('Failed to load member photo');
  });

  it.each([undefined, ''])('uses initials for a %p photoUrl', async url => {
    const all = await rowTexts({name: 'Alpha Bravo', photoUrl: url});

    expect(all[0]).toBe('AB');
  });
});

describe('the Admin badge', () => {
  it('shows for an admin member', async () => {
    expect(await rowTexts({isAdmin: true})).toContain('Admin');
  });

  it.each([false, undefined])('is absent for isAdmin %p', async isAdmin => {
    expect(await rowTexts({isAdmin})).not.toContain('Admin');
  });
});

describe('service position badges', () => {
  it('lists the positions whose holder id equals the member document id', async () => {
    mockState.positions = [
      {id: 'p1', groupId: 'g1', name: 'Secretary', currentHolderId: 'g1_u-a'},
      {id: 'p2', groupId: 'g1', name: 'GSR', currentHolderId: 'g1_u-a'},
      {id: 'p3', groupId: 'g1', name: 'Treasurer', currentHolderId: 'g1_u-b'},
    ];
    mockState.members = [member('a'), member('b')];
    const tree = await render();

    expect(textsIn(tree.root, row)).toEqual([
      'MA',
      'Member a',
      'Secretary',
      'GSR',
    ]);
    expect(textsIn(tree.root, 'group-member-item-g1_u-b')).toEqual([
      'MB',
      'Member b',
      'Treasurer',
    ]);
  });

  it('does not match a holder stored as the user id', async () => {
    mockState.positions = [
      {id: 'p1', groupId: 'g1', name: 'Secretary', currentHolderId: 'u-a'},
    ];
    expect(await rowTexts({})).not.toContain('Secretary');
  });

  it.each([null, undefined])(
    'ignores a vacant (%p holder) position',
    async holder => {
      mockState.positions = [
        {id: 'p1', groupId: 'g1', name: 'Secretary', currentHolderId: holder},
      ];
      expect(await rowTexts({})).not.toContain('Secretary');
    },
  );

  it('renders no badge row for a member holding nothing', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    const icons = byTestID(tree.root, row)[0]
      .findAll(n => n.type === 'Icon')
      .map(n => n.props.name);

    expect(icons).not.toContain('badge-account');
  });
});

describe('the sobriety date', () => {
  beforeEach(() => useZone('Asia/Tokyo'));

  it('shows the long US date when set and shown', async () => {
    const all = await rowTexts({
      sobrietyDate: '2020-03-15T12:00:00.000Z',
      showSobrietyDate: true,
    });

    expect(all).toContain('March 15, 2020');
  });

  it.each([false, undefined, 'true', 1])(
    'is hidden unless showSobrietyDate is exactly true (%p)',
    async show => {
      const all = await rowTexts({
        sobrietyDate: '2020-03-15T12:00:00.000Z',
        showSobrietyDate: show,
      });

      expect(all).toEqual(['MA', 'Member a']);
    },
  );

  it.each([undefined, ''])('is hidden for a %p date', async date => {
    const all = await rowTexts({sobrietyDate: date, showSobrietyDate: true});

    expect(all).toEqual(['MA', 'Member a']);
  });

  it('shows "Invalid Date" for an unparseable date', async () => {
    const all = await rowTexts({
      sobrietyDate: 'not a date',
      showSobrietyDate: true,
    });

    expect(all).toContain('Invalid Date');
  });

  it.each([
    ['Asia/Tokyo', 'March 15, 2020'],
    ['UTC', 'March 15, 2020'],
    ['America/Chicago', 'March 14, 2020'],
  ])(
    'reads a date-only string as UTC midnight, so in %s it shows %s',
    async (zone, shown) => {
      useZone(zone);
      const all = await rowTexts({
        sobrietyDate: '2020-03-15',
        showSobrietyDate: true,
      });

      expect(all).toContain(shown);
    },
  );

  it('formats in the device zone for a full timestamp', async () => {
    useZone('America/Chicago');
    const all = await rowTexts({
      sobrietyDate: '2020-03-15T03:00:00.000Z',
      showSobrietyDate: true,
    });

    expect(all).toContain('March 14, 2020');
  });

  it('shows the calendar icon beside the date', async () => {
    mockState.members = [
      member('a', {sobrietyDate: '2020-03-15', showSobrietyDate: true}),
    ];
    const tree = await render();

    expect(has(tree.root, row)).toBe(true);
    expect(
      byTestID(tree.root, row)[0]
        .findAll(n => n.type === 'Icon')
        .map(n => n.props.name),
    ).toContain('calendar-check');
  });
});
