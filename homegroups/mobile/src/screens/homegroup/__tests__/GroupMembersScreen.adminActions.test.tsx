/**
 * GroupMembersScreen: the admin's per-row Toggle Admin and Remove actions, and
 * which rows offer a non-admin the Request Removal button.
 */
import {
  alertSpy,
  asAdmin,
  dispatchedTypes,
  member,
  mockNavigate,
  mockState,
  pressAlertButton,
  removeMember,
  render,
  setUp,
  toggleAdmin,
} from '../../../__tests__/groupMembersHarness';
import {has, pressID, textsIn} from '../../../__tests__/groupMembersQueries';

setUp();

const FETCHES = ['members/fetch', 'positions/fetch'];
const actionsShown = (root: Parameters<typeof has>[0], key: string) => [
  has(root, `member-admin-toggle-g1_u-${key}`),
  has(root, `member-remove-button-g1_u-${key}`),
];

describe('which rows show the admin actions', () => {
  it('an admin sees both actions on every non-admin row only', async () => {
    asAdmin({
      members: [
        member('a'),
        member('b', {isAdmin: true}),
        member('me', {isAdmin: false}),
      ],
    });
    const tree = await render();

    expect(actionsShown(tree.root, 'a')).toEqual([true, true]);
    expect(actionsShown(tree.root, 'b')).toEqual([false, false]);
    expect(actionsShown(tree.root, 'me')).toEqual([true, true]);
  });

  it('a non-admin sees no admin actions', async () => {
    mockState.members = [member('a')];
    const tree = await render();

    expect(actionsShown(tree.root, 'a')).toEqual([false, false]);
  });
});

describe('Toggle Admin', () => {
  beforeEach(() => asAdmin({members: [member('a'), member('b')]}));

  it('asks first, naming no member', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-admin-toggle-g1_u-b');

    expect(alertSpy).toHaveBeenCalledWith(
      'Toggle Admin',
      'Are you sure you want to make this member an admin?',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Toggle', onPress: expect.any(Function)},
      ],
    );
    expect(dispatchedTypes()).toEqual(FETCHES);
  });

  it('toggles the pressed member by user id on confirm', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-admin-toggle-g1_u-b');
    await pressAlertButton('Toggle');

    expect(toggleAdmin).toHaveBeenCalledTimes(1);
    expect(toggleAdmin).toHaveBeenCalledWith({groupId: 'g1', userId: 'u-b'});
    expect(dispatchedTypes()).toEqual([...FETCHES, 'members/toggleAdmin']);
  });

  it('does not open the member details', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-admin-toggle-g1_u-b');
    await pressAlertButton('Toggle');

    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('does not refetch or alert after the toggle', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-admin-toggle-g1_u-a');
    await pressAlertButton('Toggle');

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(dispatchedTypes()).toEqual([...FETCHES, 'members/toggleAdmin']);
  });
});

describe('Remove', () => {
  beforeEach(() => asAdmin({members: [member('a'), member('b')]}));

  it('asks first, naming no member', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-remove-button-g1_u-a');

    expect(alertSpy).toHaveBeenCalledWith(
      'Remove Member',
      'Are you sure you want to remove this member from the group?',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Remove', onPress: expect.any(Function)},
      ],
    );
    expect(dispatchedTypes()).toEqual(FETCHES);
  });

  it('removes the pressed member by user id on confirm', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-remove-button-g1_u-a');
    await pressAlertButton('Remove');

    expect(removeMember).toHaveBeenCalledTimes(1);
    expect(removeMember).toHaveBeenCalledWith({groupId: 'g1', userId: 'u-a'});
    expect(toggleAdmin).not.toHaveBeenCalled();
    expect(dispatchedTypes()).toEqual([...FETCHES, 'members/remove']);
  });

  it('keeps the row on screen until the store drops it', async () => {
    const tree = await render();
    await pressID(tree.root, 'member-remove-button-g1_u-a');
    await pressAlertButton('Remove');

    expect(has(tree.root, 'group-member-item-g1_u-a')).toBe(true);
  });
});

describe('Request Removal', () => {
  it('shows on other admins rows for a non-admin', async () => {
    mockState.members = [
      member('a', {isAdmin: true}),
      member('b'),
      member('me', {isAdmin: true}),
    ];
    const tree = await render();

    expect(textsIn(tree.root, 'group-member-item-g1_u-a')).toContain(
      'Request Removal',
    );
    expect(textsIn(tree.root, 'group-member-item-g1_u-b')).not.toContain(
      'Request Removal',
    );
    expect(textsIn(tree.root, 'group-member-item-g1_u-me')).not.toContain(
      'Request Removal',
    );
  });

  it('is never shown to an admin', async () => {
    asAdmin({members: [member('a', {isAdmin: true})]});
    const tree = await render();

    expect(textsIn(tree.root, 'group-member-item-g1_u-a')).not.toContain(
      'Request Removal',
    );
  });

  it('shows on every admin row when signed out', async () => {
    mockState.currentUser = null;
    mockState.members = [member('me', {isAdmin: true})];
    const tree = await render();

    expect(textsIn(tree.root, 'group-member-item-g1_u-me')).toContain(
      'Request Removal',
    );
  });
});
