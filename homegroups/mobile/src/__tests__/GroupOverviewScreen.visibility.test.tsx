import {Alert} from 'react-native';
import {
  act,
  byTestID,
  has,
  mockDispatch,
  render,
  resetState,
  setUp,
  texts,
} from './groupOverviewHarness';

// Characterization tests: pin what each role sees on the overview screen, so
// the screen can be split without drift.
setUp();

describe('GroupOverviewScreen — membership', () => {
  it('shows Join and hides member-only tiles for a non-member', async () => {
    resetState({isMember: false});
    const root = await render();
    expect(has(root, 'group-overview-join-button')).toBe(true);
    expect(has(root, 'group-overview-leave-button')).toBe(false);
    expect(has(root, 'group-overview-chat-tile')).toBe(false);
    expect(has(root, 'group-overview-phone-list-tile')).toBe(false);
  });

  it('shows Leave, Chat and the admin-request link for a member', async () => {
    const root = await render();
    expect(has(root, 'group-overview-leave-button')).toBe(true);
    expect(has(root, 'group-overview-join-button')).toBe(false);
    expect(has(root, 'group-overview-chat-tile')).toBe(true);
    expect(has(root, 'group-overview-request-admin-link')).toBe(true);
  });

  it('joins the group, then refreshes the user, then confirms', async () => {
    resetState({isMember: false});
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const root = await render();
    mockDispatch.mockClear();
    await act(async () => {
      await byTestID(root, 'group-overview-join-button')[0].props.onPress();
    });
    const types = mockDispatch.mock.calls.map(c => c[0].type);
    expect(types.slice(0, 2)).toEqual(['groups/join', 'auth/fetchUser']);
    expect(Alert.alert).toHaveBeenCalledWith(
      'Success',
      "You've joined Test Group!",
    );
  });

  it('shows the pending status instead of the request link', async () => {
    resetState({
      group: {
        id: 'g1',
        admins: ['other'],
        pendingAdminRequests: [{uid: 'user1'}],
      },
    });
    const root = await render();
    expect(has(root, 'group-overview-request-admin-link')).toBe(false);
    expect(texts(root)).toContain('Admin request pending');
  });
});

describe('GroupOverviewScreen — roles', () => {
  it('hides admin actions and moderation from a non-admin', async () => {
    const root = await render();
    expect(has(root, 'group-admin-actions-section')).toBe(false);
    expect(has(root, 'group-overview-moderation-tile')).toBe(false);
    expect(has(root, 'group-overview-secretary-toolkit-tile')).toBe(false);
  });

  it('shows admin actions and the moderation badge to an admin', async () => {
    resetState({
      group: {id: 'g1', admins: ['user1'], isClaimed: true},
      pendingReportCount: 3,
    });
    const root = await render();
    expect(has(root, 'group-admin-actions-section')).toBe(true);
    expect(has(root, 'group-overview-moderation-tile')).toBe(true);
    expect(texts(root)).toContain('3');
    expect(has(root, 'group-overview-secretary-toolkit-tile')).toBe(true);
  });

  it('shows the secretary tiles to a member holding the secretary role', async () => {
    resetState({members: [{userId: 'user1', roles: ['secretary']}]});
    const root = await render();
    expect(has(root, 'group-overview-secretary-toolkit-tile')).toBe(true);
    expect(has(root, 'group-overview-minutes-archive-tile')).toBe(true);
  });

  it('offers the claim button only on an unclaimed group', async () => {
    resetState({group: {id: 'g1', admins: []}});
    let root = await render();
    expect(has(root, 'group-overview-claim-button')).toBe(true);
    resetState();
    root = await render();
    expect(has(root, 'group-overview-claim-button')).toBe(false);
  });
});
