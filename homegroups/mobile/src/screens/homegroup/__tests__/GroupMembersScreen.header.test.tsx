/**
 * GroupMembersScreen: who counts as an admin, the header (count, Invite, View
 * Admin Removal Votes), the invite modal and the empty state.
 */
import {
  asAdmin,
  member,
  mockInviteProps,
  mockNavigate,
  mockState,
  render,
  rerender,
  setUp,
  act,
} from '../../../__tests__/groupMembersHarness';
import {
  has,
  hasText,
  pressID,
  pressText,
  texts,
} from '../../../__tests__/groupMembersQueries';

setUp();

const EMPTY_ADMIN =
  'Start building your group by inviting members. You can invite them via email or share an invite link.';
const EMPTY_MEMBER =
  'No members have joined this group yet. Check back later or contact a group admin.';

describe('who counts as an admin', () => {
  it('is an admin when the group admins include the signed-in uid', async () => {
    asAdmin();
    const tree = await render();

    expect(has(tree.root, 'group-members-invite-button')).toBe(true);
  });

  it.each([
    ['admins without the uid', {admins: ['u-other']}],
    ['an empty admins list', {admins: []}],
    ['no admins field', {}],
  ])('is not an admin with %s', async (_label, fields) => {
    mockState.group = {id: 'g1', name: 'Test Group', ...fields};
    const tree = await render();

    expect(has(tree.root, 'group-members-invite-button')).toBe(false);
  });

  it('is not an admin when signed out', async () => {
    asAdmin({currentUser: null});
    const tree = await render();

    expect(has(tree.root, 'group-members-invite-button')).toBe(false);
  });

  it('is not an admin while the group is not loaded', async () => {
    mockState.group = undefined;
    const tree = await render();

    expect(has(tree.root, 'group-members-invite-button')).toBe(false);
  });

  it('becomes an admin when the group arrives with the uid', async () => {
    mockState.group = undefined;
    const tree = await render();
    asAdmin();
    await rerender(tree);

    expect(has(tree.root, 'group-members-invite-button')).toBe(true);
  });

  it('drops admin when the group changes to one without the uid', async () => {
    asAdmin();
    const tree = await render();
    mockState.group = {id: 'g1', name: 'Test Group', admins: ['u-other']};
    await rerender(tree);

    expect(has(tree.root, 'group-members-invite-button')).toBe(false);
  });

  it('keeps admin when the group changes while signed out', async () => {
    asAdmin();
    const tree = await render();
    mockState.currentUser = null;
    mockState.group = {id: 'g1', name: 'Renamed', admins: []};
    await rerender(tree);

    expect(has(tree.root, 'group-members-invite-button')).toBe(true);
  });
});

describe('the header', () => {
  it.each([
    [0, '0 Members'],
    [1, '1 Members'],
    [3, '3 Members'],
  ])('counts %i members', async (count, label) => {
    mockState.members = ['a', 'b', 'c'].slice(0, count).map(k => member(k));
    const tree = await render();

    expect(hasText(tree.root, label)).toBe(true);
  });

  it('shows the sections in order, and All Members even with no positions', async () => {
    mockState.members = [member('a')];
    const tree = await render();
    const all = texts(tree.root);

    expect(all.slice(0, 3)).toEqual([
      '1 Members',
      'View Admin Removal Votes',
      'All Members',
    ]);
  });

  it.each([
    ['an admin', true],
    ['a member', false],
  ])(
    'View Admin Removal Votes navigates for %s with the group name',
    async (_label, admin) => {
      if (admin) {
        asAdmin();
      }
      const tree = await render();
      await pressText(tree.root, 'View Admin Removal Votes');

      expect(mockNavigate).toHaveBeenCalledWith('AdminRemovalRequests', {
        groupId: 'g1',
        groupName: 'Test Group',
      });
    },
  );

  it('passes an empty group name before the group loads', async () => {
    mockState.group = undefined;
    const tree = await render();
    await pressText(tree.root, 'View Admin Removal Votes');

    expect(mockNavigate).toHaveBeenCalledWith('AdminRemovalRequests', {
      groupId: 'g1',
      groupName: '',
    });
  });
});

describe('the invite modal', () => {
  it('is mounted hidden with the route group and its name', async () => {
    await render();

    expect(mockInviteProps.current).toMatchObject({
      visible: false,
      groupId: 'g1',
      groupName: 'Test Group',
    });
  });

  it('opens from the header Invite and closes through onClose', async () => {
    asAdmin({members: [member('a')]});
    const tree = await render();
    expect(hasText(tree.root, 'Invite')).toBe(true);

    await pressID(tree.root, 'group-members-invite-button');
    expect(mockInviteProps.current?.visible).toBe(true);

    await act(async () => {
      mockInviteProps.current?.onClose();
    });
    expect(mockInviteProps.current?.visible).toBe(false);
  });

  it('opens from the empty-state Invite Members', async () => {
    asAdmin();
    const tree = await render();
    await pressID(tree.root, 'empty-state-invite-button');

    expect(mockInviteProps.current?.visible).toBe(true);
  });

  it('keeps the name it first saw when the group later goes missing', async () => {
    const tree = await render();
    mockState.group = undefined;
    await rerender(tree);

    expect(mockInviteProps.current?.groupName).toBe('Test Group');
  });

  it('follows a renamed group', async () => {
    const tree = await render();
    mockState.group = {id: 'g1', name: 'Renamed Group', admins: []};
    await rerender(tree);

    expect(mockInviteProps.current?.groupName).toBe('Renamed Group');
  });
});

describe('the empty state', () => {
  it('invites an admin to add members, with both Invite buttons', async () => {
    asAdmin();
    const tree = await render();

    expect(hasText(tree.root, 'No Members Yet')).toBe(true);
    expect(hasText(tree.root, EMPTY_ADMIN)).toBe(true);
    expect(hasText(tree.root, EMPTY_MEMBER)).toBe(false);
    expect(hasText(tree.root, 'Invite Members')).toBe(true);
    expect(has(tree.root, 'empty-state-invite-button')).toBe(true);
    expect(has(tree.root, 'group-members-invite-button')).toBe(true);
  });

  it('tells a member to check back, with no Invite buttons', async () => {
    const tree = await render();

    expect(hasText(tree.root, 'No Members Yet')).toBe(true);
    expect(hasText(tree.root, EMPTY_MEMBER)).toBe(true);
    expect(hasText(tree.root, EMPTY_ADMIN)).toBe(false);
    expect(has(tree.root, 'empty-state-invite-button')).toBe(false);
    expect(has(tree.root, 'group-members-invite-button')).toBe(false);
  });

  it('is gone once there is a member', async () => {
    asAdmin({members: [member('a')]});
    const tree = await render();

    expect(hasText(tree.root, 'No Members Yet')).toBe(false);
    expect(has(tree.root, 'empty-state-invite-button')).toBe(false);
  });
});
