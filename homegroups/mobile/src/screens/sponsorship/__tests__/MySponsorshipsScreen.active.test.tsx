/**
 * MySponsorshipsScreen: the actions on an active sponsorship, from both
 * sides: Message (navigates to the Home stack's SponsorChat with exact params)
 * and End (confirm, updateSponsorshipStatus 'terminated', reload).
 */
import {
  ME,
  lastAlert,
  mockDispatch,
  mockGetDocs,
  mockNav,
  mockParentNavigate,
  pressAlertButton,
  pressText,
  render,
  resetState,
  setUp,
  sponsorshipDoc,
  unwrapRejects,
  updateSponsorshipStatus,
} from '../../../__tests__/mySponsorshipsHarness';

setUp();

const mySponsor = (fields: Record<string, unknown> = {}) =>
  sponsorshipDoc('sp-sponsor', {
    groupId: 'g1',
    groupName: 'Fake Group',
    sponsorId: 'u7',
    sponsorName: 'Sponsor Two',
    sponseeId: ME,
    ...fields,
  });
const mySponsee = (fields: Record<string, unknown> = {}) =>
  sponsorshipDoc('sp-sponsee', {
    groupId: 'g2',
    sponsorId: ME,
    sponseeId: 'u2',
    sponseeName: 'Sponsee One',
    ...fields,
  });

/** One card as sponsee (index 0) and one as sponsor (index 1). */
const bothSides = (sponsor = mySponsor(), sponsee = mySponsee()) =>
  resetState({asSponsee: [sponsor], asSponsor: [sponsee]});

describe('Message', () => {
  it('opens SponsorChat in the Home stack for my sponsor', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'Message', 0);
    expect(mockParentNavigate).toHaveBeenCalledTimes(1);
    expect(mockParentNavigate).toHaveBeenCalledWith('Home', {
      screen: 'SponsorChat',
      params: {
        groupId: 'g1',
        groupName: '',
        sponsorId: 'u7',
        sponseeId: ME,
        sponsorName: 'Sponsor Two',
        sponseeName: 'You',
      },
    });
  });

  it('opens SponsorChat for my sponsee, naming me as the sponsor', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'Message', 1);
    expect(mockParentNavigate).toHaveBeenCalledWith('Home', {
      screen: 'SponsorChat',
      params: {
        groupId: 'g2',
        groupName: '',
        sponsorId: ME,
        sponseeId: 'u2',
        sponsorName: 'You',
        sponseeName: 'Sponsee One',
      },
    });
  });

  it('passes the stored names when both are present', async () => {
    bothSides(mySponsor({sponseeName: 'Me Fake'}), mySponsee());
    const tree = await render();
    await pressText(tree.root, 'Message', 0);
    expect(mockParentNavigate.mock.calls[0][1].params.sponseeName).toBe(
      'Me Fake',
    );
  });

  it("passes 'Unknown' for a nameless other person", async () => {
    bothSides(mySponsor({sponsorName: undefined}), mySponsee());
    const tree = await render();
    await pressText(tree.root, 'Message', 0);
    expect(mockParentNavigate.mock.calls[0][1].params.sponsorName).toBe(
      'Unknown',
    );
  });

  it('does nothing when there is no parent navigator', async () => {
    bothSides();
    mockNav.parent = undefined;
    const tree = await render();
    await expect(pressText(tree.root, 'Message', 0)).resolves.toBeUndefined();
    expect(mockParentNavigate).not.toHaveBeenCalled();
  });
});

describe('End', () => {
  it('confirms with my sponsor name, destructively', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'End', 0);
    const [title, message, buttons] = lastAlert();
    expect(title).toBe('End Sponsorship');
    expect(message).toBe(
      'Are you sure you want to end your sponsorship with Sponsor Two? This cannot be undone.',
    );
    expect(buttons?.map(b => [b.text, b.style])).toEqual([
      ['Cancel', 'cancel'],
      ['End Sponsorship', 'destructive'],
    ]);
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('confirms with my sponsee name from the sponsor side', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'End', 1);
    expect(lastAlert()[1]).toBe(
      'Are you sure you want to end your sponsorship with Sponsee One? This cannot be undone.',
    );
  });

  it('terminates my sponsor relationship, confirms and reloads', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'End', 0);
    await pressAlertButton('End Sponsorship');
    expect(updateSponsorshipStatus).toHaveBeenCalledWith({
      groupId: 'g1',
      sponsorshipId: 'sp-sponsor',
      status: 'terminated',
    });
    expect(mockDispatch).toHaveBeenCalledWith({
      type: 'sponsorship/updateStatus',
      arg: {groupId: 'g1', sponsorshipId: 'sp-sponsor', status: 'terminated'},
    });
    expect(lastAlert()).toEqual([
      'Sponsorship Ended',
      'Your sponsorship with Sponsor Two has been ended.',
    ]);
    expect(mockGetDocs).toHaveBeenCalledTimes(8);
  });

  it('terminates a sponsee relationship by its own id and group', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'End', 1);
    await pressAlertButton('End Sponsorship');
    expect(updateSponsorshipStatus).toHaveBeenCalledWith({
      groupId: 'g2',
      sponsorshipId: 'sp-sponsee',
      status: 'terminated',
    });
    expect(lastAlert()[1]).toBe(
      'Your sponsorship with Sponsee One has been ended.',
    );
  });

  it("names 'Unknown' when the other person has no name", async () => {
    bothSides(mySponsor(), mySponsee({sponseeName: undefined}));
    const tree = await render();
    await pressText(tree.root, 'End', 1);
    expect(lastAlert()[1]).toBe(
      'Are you sure you want to end your sponsorship with Unknown? This cannot be undone.',
    );
  });

  it('does nothing on Cancel', async () => {
    bothSides();
    const tree = await render();
    await pressText(tree.root, 'End', 0);
    await pressAlertButton('Cancel');
    expect(mockDispatch).not.toHaveBeenCalled();
    expect(mockGetDocs).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['an Error', new Error('Not a member'), 'Not a member'],
    ['a rejected string', 'Denied', 'Failed to end sponsorship.'],
    ['an object without a message', {}, 'Failed to end sponsorship.'],
  ])('shows %s as the error and does not reload', async (_l, err, shown) => {
    bothSides();
    const tree = await render();
    unwrapRejects(err);
    await pressText(tree.root, 'End', 0);
    await pressAlertButton('End Sponsorship');
    expect(lastAlert()).toEqual(['Error', shown]);
    expect(mockGetDocs).toHaveBeenCalledTimes(4);
  });
});
