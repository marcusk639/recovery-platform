import {
  cardNames,
  has,
  hasText,
  ME,
  member,
  mockHttpsCallable,
  mockState,
  mockStoreState,
  render,
  rerender,
  resetState,
  selectMembersByGroupId,
  setUp,
  sponsorList,
  styleOf,
  textNodes,
} from '../../../__tests__/groupSponsorsHarness';

setUp();

describe('GroupSponsorsScreen, This Group list', () => {
  it('reads the members of the route group from the store', async () => {
    resetState();
    await render();
    expect(selectMembersByGroupId).toHaveBeenCalledWith(mockStoreState, 'g1');
  });

  it('opens on This Group and never calls the cross-group callable', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    expect(cardNames(tree.root)).toEqual(['Test Sponsor a']);
    expect(mockHttpsCallable).not.toHaveBeenCalled();
    const [thisGroup] = textNodes(tree.root, 'This Group');
    expect(styleOf(thisGroup).color).toBe('#FFFFFF');
    const [myGroups] = textNodes(tree.root, 'My Groups');
    expect(styleOf(myGroups).color).toBe('#757575');
  });

  it('lists only members whose sponsor settings say available, in store order', async () => {
    mockState.members = [
      member('a'),
      member('b', {sponsorSettings: {isAvailable: false}}),
      member('c', {sponsorSettings: undefined}),
      member('d', {sponsorSettings: {}}),
      member('e', {sponsorSettings: {isAvailable: true, bio: 'Hi'}}),
    ];
    const tree = await render();
    expect(cardNames(tree.root)).toEqual(['Test Sponsor a', 'Test Sponsor e']);
  });

  it('leaves the signed-in user out of the list, matching on userId', async () => {
    mockState.members = [
      member(ME),
      member('a'),
      // Same uid in the doc id but a different userId: still listed.
      member('b', {id: `g1_${ME}`}),
    ];
    const tree = await render();
    expect(cardNames(tree.root)).toEqual(['Test Sponsor a', 'Test Sponsor b']);
  });

  it('lists everyone available when nobody is signed in', async () => {
    mockState.currentUser = null;
    mockState.members = [member(ME), member('a')];
    const tree = await render();
    expect(cardNames(tree.root)).toEqual([`Test Sponsor ${ME}`, 'Test Sponsor a']);
    expect(hasText(tree.root, 'Request as Sponsor')).toBe(true);
  });

  it('shows the This Group empty state when nobody is available', async () => {
    mockState.members = [member('a', {sponsorSettings: {isAvailable: false}})];
    const tree = await render();
    expect(has(tree.root, 'sponsors-empty-state')).toBe(true);
    expect(hasText(tree.root, 'No sponsors available at this time')).toBe(true);
    expect(
      hasText(
        tree.root,
        'Check back later or consider becoming a sponsor yourself',
      ),
    ).toBe(true);
    expect(
      hasText(tree.root, 'No available sponsors found across your groups'),
    ).toBe(false);
  });

  it('shows the empty state when the only available member is me', async () => {
    mockState.members = [member(ME)];
    const tree = await render();
    expect(has(tree.root, 'sponsors-empty-state')).toBe(true);
    expect(cardNames(tree.root)).toEqual([]);
  });

  it('hides the empty state when there is a sponsor', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    expect(has(tree.root, 'sponsors-empty-state')).toBe(false);
    expect(has(tree.root, 'sponsors-list')).toBe(true);
  });

  it('keys rows by id and group name', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    const {keyExtractor} = sponsorList(tree.root).props;
    expect(keyExtractor({id: 'x', _groupName: 'G'})).toBe('x-G');
    expect(keyExtractor({id: 'x'})).toBe('x-');
    expect(keyExtractor({id: 'x', _groupName: ''})).toBe('x-');
  });

  it('follows the store when the members change', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    mockState.members = [member('a'), member('b')];
    await rerender(tree);
    expect(cardNames(tree.root)).toEqual(['Test Sponsor a', 'Test Sponsor b']);
  });

  it('shows no banner and no loading text in the default state', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    expect(
      hasText(
        tree.root,
        'You already have an active sponsor in this group. View your sponsorships from your Profile.',
      ),
    ).toBe(false);
    expect(hasText(tree.root, 'Loading sponsors from your groups...')).toBe(
      false,
    );
  });
});
