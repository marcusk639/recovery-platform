import {
  alertCalls,
  cardOf,
  crossSponsor,
  hasText,
  ME,
  member,
  mockCallable,
  mockState,
  pressableOf,
  pressText,
  render,
  requestSponsorship,
  setUp,
  textNodes,
  texts,
  typeMessage,
} from '../../../__tests__/groupSponsorsHarness';

setUp();

const BANNER =
  'You already have an active sponsor in this group. View your sponsorships from your Profile.';

async function myGroups(sponsors: unknown[]) {
  mockCallable.mockResolvedValue({data: {sponsors}});
  const tree = await render();
  await pressText(tree.root, 'My Groups');
  return tree;
}

/** Opens the form from one card, types, sends; returns the thunk argument. */
async function sendFrom(
  tree: Awaited<ReturnType<typeof myGroups>>,
  cardIndex = 0,
) {
  const buttons = textNodes(tree.root, 'Request as Sponsor');
  await pressText(pressableOf(buttons[cardIndex]), 'Request as Sponsor');
  await typeMessage(tree.root, 'Hi');
  await pressText(tree.root, 'Send Request');
  return (requestSponsorship as unknown as jest.Mock).mock.calls.at(-1)?.[0];
}

describe('GroupSponsorsScreen, requesting from My Groups', () => {
  it('names the sponsor’s group in the form', async () => {
    const tree = await myGroups([crossSponsor('x', 'g2')]);
    await pressText(
      cardOf(tree.root, 'Test Sponsor x'),
      'Request as Sponsor',
    );
    expect(hasText(tree.root, 'Request Sponsorship')).toBe(true);
    expect(hasText(tree.root, 'from Test Group g2')).toBe(true);
  });

  it('sends to the sponsor’s own group, addressed by user id', async () => {
    const tree = await myGroups([crossSponsor('x', 'g2')]);
    expect(await sendFrom(tree)).toEqual({
      groupId: 'g2',
      sponsorId: 'x',
      message: 'Hi',
    });
    expect(alertCalls()).toEqual([
      [
        'Request Sent',
        'Your sponsorship request has been sent to Test Sponsor x. They will be notified and can accept or decline your request.',
      ],
    ]);
  });

  it('falls back to the route group when the group name is empty', async () => {
    const tree = await myGroups([crossSponsor('x', 'g2', {groupName: ''})]);
    await pressText(
      cardOf(tree.root, 'Test Sponsor x'),
      'Request as Sponsor',
    );
    expect(texts(tree.root).some(t => t.startsWith('from '))).toBe(false);
    await typeMessage(tree.root, 'Hi');
    await pressText(tree.root, 'Send Request');
    expect(requestSponsorship).toHaveBeenCalledWith({
      groupId: 'g1',
      sponsorId: 'x',
      message: 'Hi',
    });
  });

  it('targets the first listed group for a sponsor shared by two groups', async () => {
    const tree = await myGroups([
      crossSponsor('x', 'g2'),
      crossSponsor('x', 'g3'),
    ]);
    // Pressed on the g3 card, the request still goes to g2 (looked up by uid).
    expect(await sendFrom(tree, 1)).toEqual({
      groupId: 'g2',
      sponsorId: 'x',
      message: 'Hi',
    });
    expect(hasText(tree.root, 'Request Sponsorship')).toBe(false);
  });

  it('opens on the second card’s group name even though it sends to the first', async () => {
    const tree = await myGroups([
      crossSponsor('x', 'g2'),
      crossSponsor('x', 'g3'),
    ]);
    const buttons = textNodes(tree.root, 'Request as Sponsor');
    await pressText(pressableOf(buttons[1]), 'Request as Sponsor');
    expect(hasText(tree.root, 'from Test Group g3')).toBe(true);
  });

  it('uses the route group after switching back to This Group', async () => {
    mockState.members = [member('a')];
    const tree = await myGroups([crossSponsor('x', 'g2')]);
    await pressText(tree.root, 'This Group');
    expect(await sendFrom(tree)).toEqual({
      groupId: 'g1',
      sponsorId: 'g1_a',
      message: 'Hi',
    });
  });

  it('blocks every cross-group sponsor when I have an active sponsor in the route group', async () => {
    mockState.sponsorships = [
      {groupId: 'g1', sponseeId: ME, sponsorId: 'z', status: 'active'},
    ];
    const tree = await myGroups([crossSponsor('x', 'g2')]);
    expect(hasText(tree.root, BANNER)).toBe(true);
    const [label] = textNodes(tree.root, 'Already Have a Sponsor');
    expect(pressableOf(label).props.disabled).toBe(true);
  });

  it('does not block for an active sponsor in the sponsor’s own group', async () => {
    mockState.sponsorships = [
      {groupId: 'g2', sponseeId: ME, sponsorId: 'z', status: 'active'},
    ];
    const tree = await myGroups([crossSponsor('x', 'g2')]);
    expect(hasText(tree.root, BANNER)).toBe(false);
    expect(await sendFrom(tree)).toEqual({
      groupId: 'g2',
      sponsorId: 'x',
      message: 'Hi',
    });
  });
});
