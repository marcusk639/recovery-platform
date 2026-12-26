import {ActivityIndicator} from 'react-native';
import {
  act,
  alertCalls,
  cardNames,
  cardOf,
  crossSponsor,
  deferred,
  flush,
  has,
  hasText,
  icons,
  ME,
  member,
  mockCallable,
  mockHttpsCallable,
  mockState,
  pinNow,
  pressText,
  render,
  setUp,
  sponsorList,
  styleOf,
  textNodes,
  texts,
  userImages,
} from '../../../__tests__/groupSponsorsHarness';

setUp();

const LOADING = 'Loading sponsors from your groups...';

function respond(sponsors: unknown) {
  mockCallable.mockResolvedValue({data: {sponsors}});
}

async function openMyGroups(sponsors?: unknown) {
  respond(sponsors);
  const tree = await render();
  await pressText(tree.root, 'My Groups');
  return tree;
}

describe('GroupSponsorsScreen, My Groups mode', () => {
  it('calls getCrossGroupSponsors with an empty payload once on switching', async () => {
    await openMyGroups();
    expect(mockHttpsCallable).toHaveBeenCalledTimes(1);
    expect(mockHttpsCallable).toHaveBeenCalledWith('getCrossGroupSponsors');
    expect(mockCallable).toHaveBeenCalledTimes(1);
    expect(mockCallable).toHaveBeenCalledWith({});
  });

  it('marks My Groups as the active toggle', async () => {
    const tree = await openMyGroups();
    const [myGroups] = textNodes(tree.root, 'My Groups');
    const [thisGroup] = textNodes(tree.root, 'This Group');
    expect(styleOf(myGroups).color).toBe('#FFFFFF');
    expect(styleOf(thisGroup).color).toBe('#757575');
  });

  it('shows only the loading state while the call is in flight', async () => {
    const pending = deferred<{data: {sponsors: unknown[]}}>();
    mockCallable.mockReturnValue(pending.promise);
    mockState.members = [member('a')];
    const tree = await render();
    await pressText(tree.root, 'My Groups');
    expect(hasText(tree.root, LOADING)).toBe(true);
    const [spinner] = tree.root.findAllByType(ActivityIndicator);
    expect(spinner.props).toMatchObject({size: 'large', color: '#2196F3'});
    expect(has(tree.root, 'sponsors-list')).toBe(false);
    await act(async () => {
      pending.resolve({data: {sponsors: [crossSponsor('x', 'g2')]}});
      await flush();
    });
    expect(hasText(tree.root, LOADING)).toBe(false);
    expect(cardNames(tree.root)).toEqual(['Test Sponsor x']);
  });

  it('shows the local list again if I switch back mid-load', async () => {
    mockCallable.mockReturnValue(deferred().promise);
    mockState.members = [member('a')];
    const tree = await render();
    await pressText(tree.root, 'My Groups');
    await pressText(tree.root, 'This Group');
    expect(hasText(tree.root, LOADING)).toBe(false);
    expect(cardNames(tree.root)).toEqual(['Test Sponsor a']);
  });

  it('lists the cross-group sponsors instead of this group, minus me', async () => {
    mockState.members = [member('a')];
    const tree = await openMyGroups([
      crossSponsor('x', 'g2'),
      crossSponsor(ME, 'g3'),
      crossSponsor('y', 'g3'),
    ]);
    expect(cardNames(tree.root)).toEqual(['Test Sponsor x', 'Test Sponsor y']);
  });

  it('lists a server row marked unavailable anyway', async () => {
    const tree = await openMyGroups([
      crossSponsor('x', 'g2', {isAvailable: false}),
    ]);
    expect(cardNames(tree.root)).toEqual(['Test Sponsor x']);
  });

  it('lists a sponsor once per shared group, with distinct keys', async () => {
    const tree = await openMyGroups([
      crossSponsor('x', 'g2'),
      crossSponsor('x', 'g3'),
    ]);
    const list = sponsorList(tree.root);
    expect(list.props.data.map(list.props.keyExtractor)).toEqual([
      'x-Test Group g2',
      'x-Test Group g3',
    ]);
    expect(hasText(tree.root, 'Test Group g2')).toBe(true);
    expect(hasText(tree.root, 'Test Group g3')).toBe(true);
  });

  it('maps a server row onto the card: badge, bio, requirements, photo', async () => {
    const tree = await openMyGroups([
      crossSponsor('x', 'g2', {
        bio: 'Test bio',
        requirements: ['Call daily'],
        photoUrl: 'https://example.test/x.png',
      }),
    ]);
    const card = cardOf(tree.root, 'Test Sponsor x');
    const all = texts(card);
    expect(all).toEqual(
      expect.arrayContaining([
        'Test Group g2',
        'About',
        'Test bio',
        'Requirements',
        '• Call daily',
      ]),
    );
    expect(userImages(card)[0].props).toMatchObject({
      photoUrl: 'https://example.test/x.png',
      displayName: 'Test Sponsor x',
    });
    const badge = icons(card).find(i => i.props.name === 'account-group')!;
    expect(badge.props).toMatchObject({size: 12, color: '#1565C0'});
  });

  it('passes a null photo as undefined', async () => {
    const tree = await openMyGroups([
      crossSponsor('x', 'g2', {photoUrl: null}),
    ]);
    expect(
      userImages(cardOf(tree.root, 'Test Sponsor x'))[0].props.photoUrl,
    ).toBeUndefined();
  });

  it('shows sobriety only when the server sent a date', async () => {
    pinNow(Date.UTC(2026, 5, 20, 12));
    const tree = await openMyGroups([
      crossSponsor('x', 'g2', {sobrietyDate: '2020-03-10'}),
      crossSponsor('y', 'g2', {sobrietyDate: null}),
      crossSponsor('z', 'g2'),
    ]);
    const sober = (name: string) =>
      texts(cardOf(tree.root, name)).filter(t => t.startsWith('Sober'));
    expect(sober('Test Sponsor x')).toEqual(['Sober for over 6 years']);
    expect(sober('Test Sponsor y')).toEqual([]);
    expect(sober('Test Sponsor z')).toEqual([]);
  });

  it('hides the badge when the group name is empty', async () => {
    const tree = await openMyGroups([
      crossSponsor('x', 'g2', {groupName: ''}),
    ]);
    const card = cardOf(tree.root, 'Test Sponsor x');
    expect(icons(card).map(i => i.props.name)).toEqual(['hand-heart']);
  });

  it.each([
    ['an empty list', []],
    ['no sponsors field', undefined],
  ])('shows the My Groups empty state for %s', async (_label, sponsors) => {
    mockState.members = [member('a')];
    const tree = await openMyGroups(sponsors);
    expect(has(tree.root, 'sponsors-empty-state')).toBe(true);
    expect(
      hasText(tree.root, 'No available sponsors found across your groups'),
    ).toBe(true);
    expect(
      hasText(
        tree.root,
        'Check back later or consider becoming a sponsor yourself',
      ),
    ).toBe(false);
  });

  it('treats a missing sponsors field as an empty list, without an alert', async () => {
    const tree = await openMyGroups(undefined);
    expect(alertCalls()).toEqual([]);
    expect(cardNames(tree.root)).toEqual([]);
  });

  it('alerts the error message when the call fails, then shows the empty list', async () => {
    mockCallable.mockRejectedValue(new Error('Test callable failure'));
    const tree = await render();
    await pressText(tree.root, 'My Groups');
    expect(alertCalls()).toEqual([['Error', 'Test callable failure']]);
    expect(hasText(tree.root, LOADING)).toBe(false);
    expect(has(tree.root, 'sponsors-empty-state')).toBe(true);
  });

  it('alerts a fallback when the failure has no message', async () => {
    mockCallable.mockRejectedValue({});
    const tree = await render();
    await pressText(tree.root, 'My Groups');
    expect(alertCalls()).toEqual([
      ['Error', 'Failed to load sponsors from your groups.'],
    ]);
  });

  it('keeps the last list after a failed refetch', async () => {
    const tree = await openMyGroups([crossSponsor('x', 'g2')]);
    await pressText(tree.root, 'This Group');
    mockCallable.mockRejectedValue(new Error('Test callable failure'));
    await pressText(tree.root, 'My Groups');
    expect(cardNames(tree.root)).toEqual(['Test Sponsor x']);
  });

  it('refetches every time My Groups is chosen again, not when re-pressed', async () => {
    const tree = await openMyGroups([crossSponsor('x', 'g2')]);
    await pressText(tree.root, 'My Groups');
    expect(mockCallable).toHaveBeenCalledTimes(1);
    await pressText(tree.root, 'This Group');
    expect(mockCallable).toHaveBeenCalledTimes(1);
    respond([crossSponsor('y', 'g2')]);
    await pressText(tree.root, 'My Groups');
    expect(mockCallable).toHaveBeenCalledTimes(2);
    expect(cardNames(tree.root)).toEqual(['Test Sponsor y']);
  });

  it('switching back to This Group shows the local list without a badge', async () => {
    mockState.members = [member('a')];
    const tree = await openMyGroups([crossSponsor('x', 'g2')]);
    await pressText(tree.root, 'This Group');
    expect(cardNames(tree.root)).toEqual(['Test Sponsor a']);
    expect(hasText(tree.root, 'Test Group g2')).toBe(false);
  });

  it('keeps a signed-out user’s own rows (no uid to filter on)', async () => {
    mockState.currentUser = null;
    const tree = await openMyGroups([crossSponsor(ME, 'g2')]);
    expect(cardNames(tree.root)).toEqual([`Test Sponsor ${ME}`]);
  });
});
