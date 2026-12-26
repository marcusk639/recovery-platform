import {
  alertCalls,
  cardOf,
  forcePress,
  hasText,
  icons,
  ME,
  member,
  mockDispatch,
  mockState,
  pressableOf,
  render,
  setUp,
  styleOf,
  textNodes,
} from '../../../__tests__/groupSponsorsHarness';

setUp();

const BANNER =
  'You already have an active sponsor in this group. View your sponsorships from your Profile.';

const sponsorship = (fields: Record<string, unknown> = {}) => ({
  id: 'sp1',
  groupId: 'g1',
  sponsorId: 'u-other',
  sponseeId: ME,
  status: 'active',
  ...fields,
});

async function withSponsorships(list: Record<string, unknown>[]) {
  mockState.members = [member('a'), member('b')];
  mockState.sponsorships = list;
  return render();
}

describe('GroupSponsorsScreen, already sponsored', () => {
  it('shows the banner when I am the sponsee of an active sponsorship here', async () => {
    const tree = await withSponsorships([sponsorship()]);
    expect(hasText(tree.root, BANNER)).toBe(true);
    const [info] = icons(tree.root).filter(
      i => i.props.name === 'information-outline',
    );
    expect(info.props).toMatchObject({size: 20, color: '#1565C0'});
  });

  it('disables every Request button and relabels it', async () => {
    const tree = await withSponsorships([sponsorship()]);
    const labels = textNodes(tree.root, 'Already Have a Sponsor');
    expect(labels).toHaveLength(2);
    expect(textNodes(tree.root, 'Request as Sponsor')).toHaveLength(0);
    labels.forEach(label => {
      const button = pressableOf(label);
      expect(button.props.disabled).toBe(true);
      expect(styleOf(button).backgroundColor).toBe('#E0E0E0');
      expect(styleOf(label).color).toBe('#9E9E9E');
    });
    const heart = icons(cardOf(tree.root, 'Test Sponsor a')).find(
      i => i.props.name === 'hand-heart',
    )!;
    expect(heart.props.color).toBe('#9E9E9E');
  });

  it('alerts instead of opening the request form if the handler still runs', async () => {
    const tree = await withSponsorships([sponsorship()]);
    await forcePress(textNodes(tree.root, 'Already Have a Sponsor')[0]);
    expect(alertCalls()).toEqual([
      [
        'Already Have a Sponsor',
        'You already have an active sponsor in this group. You must end that relationship before requesting a new sponsor.',
      ],
    ]);
    expect(hasText(tree.root, 'Request Sponsorship')).toBe(false);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it.each([
    ['in another group', {groupId: 'g2'}],
    ['where someone else is the sponsee', {sponseeId: 'u-other2'}],
    ['where I am the sponsor', {sponsorId: ME, sponseeId: 'u-other'}],
    ['that is pending', {status: 'pending'}],
    ['that has ended', {status: 'ended'}],
  ])('ignores a sponsorship %s', async (_label, fields) => {
    const tree = await withSponsorships([sponsorship(fields)]);
    expect(hasText(tree.root, BANNER)).toBe(false);
    const labels = textNodes(tree.root, 'Request as Sponsor');
    expect(labels).toHaveLength(2);
    labels.forEach(label =>
      expect(pressableOf(label).props.disabled).toBe(false),
    );
  });

  it('counts a matching sponsorship anywhere in the list', async () => {
    const tree = await withSponsorships([
      sponsorship({id: 'x', groupId: 'g2'}),
      sponsorship({id: 'y', status: 'pending'}),
      sponsorship({id: 'z'}),
    ]);
    expect(hasText(tree.root, BANNER)).toBe(true);
  });

  it('treats an active sponsee-less row as mine when signed out', async () => {
    mockState.currentUser = null;
    const tree = await withSponsorships([sponsorship({sponseeId: undefined})]);
    // undefined === undefined: a sponsee-less active row counts as mine.
    expect(hasText(tree.root, BANNER)).toBe(true);
  });

  it('shows no banner when signed out and every row has a sponsee', async () => {
    mockState.currentUser = null;
    const tree = await withSponsorships([sponsorship()]);
    expect(hasText(tree.root, BANNER)).toBe(false);
  });

  it('shows the banner above an empty list too', async () => {
    mockState.members = [];
    mockState.sponsorships = [sponsorship()];
    const tree = await render();
    expect(hasText(tree.root, BANNER)).toBe(true);
    expect(hasText(tree.root, 'No sponsors available at this time')).toBe(
      true,
    );
  });
});
