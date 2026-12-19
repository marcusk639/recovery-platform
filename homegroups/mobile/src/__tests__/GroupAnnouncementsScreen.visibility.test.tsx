import {RefreshControl} from 'react-native';
import {
  ADMIN_GROUP,
  MEMBER_GROUP,
  act,
  announcement,
  byTestID,
  fetchAnnouncementsForGroup,
  has,
  mockAuth,
  mockChildProps,
  mockNavigate,
  mockResults,
  mockState,
  mockTrial,
  hangs,
  pressID,
  render,
  renderTree,
  rerender,
  resetState,
  setUp,
  texts,
} from './groupAnnouncementsHarness';

// Characterization tests: pin what each role sees, the subscription gate and
// the loading, empty and error states before the screen is split.
setUp();

const ADMIN_ONLY = [
  'group-announcements-create-button',
  'announcement-delete-button-a1',
];
const fetchCalls = () => (fetchAnnouncementsForGroup as jest.Mock).mock.calls;

describe('GroupAnnouncementsScreen — roles', () => {
  it('shows an admin the create button, delete buttons and read counts', async () => {
    resetState({announcements: [announcement({readCount: 4})]});
    const root = await render();
    ADMIN_ONLY.forEach(id => expect(has(root, id)).toBe(true));
    expect(texts(root)).toContain('4 read');
    expect(has(root, 'announcements-ask-admin-upgrade-button')).toBe(false);
  });

  it('shows 0 read when an announcement has no read count', async () => {
    resetState({announcements: [announcement()]});
    expect(texts(await render())).toContain('0 read');
  });

  it('shows a member only the ask-admin button, without read counts', async () => {
    resetState({
      group: MEMBER_GROUP,
      announcements: [announcement({readCount: 4})],
    });
    const root = await render();
    ADMIN_ONLY.forEach(id => expect(has(root, id)).toBe(false));
    expect(texts(root).some(t => t.endsWith(' read'))).toBe(false);
    expect(has(root, 'announcements-ask-admin-upgrade-button')).toBe(true);
  });

  it('shows a non-member the same view as a member', async () => {
    resetState({
      group: {...MEMBER_GROUP, members: ['other']},
      announcements: [announcement()],
    });
    const root = await render();
    expect(has(root, 'announcement-card-a1')).toBe(true);
    expect(has(root, 'group-announcements-create-button')).toBe(false);
    expect(has(root, 'announcements-ask-admin-upgrade-button')).toBe(true);
  });

  it('treats a signed-out user as a non-admin', async () => {
    mockAuth.currentUser = null;
    const root = await render();
    expect(has(root, 'group-announcements-create-button')).toBe(false);
    expect(has(root, 'announcements-ask-admin-upgrade-button')).toBe(true);
  });

  it('decides admin status once per group, not when the group arrives later', async () => {
    resetState({group: undefined});
    const tree = await renderTree();
    mockState.group = ADMIN_GROUP;
    await rerender(tree);
    expect(has(tree.root, 'group-announcements-create-button')).toBe(false);
  });

  it('fetches as a member first, then again as an admin', async () => {
    await render();
    expect(fetchCalls()).toEqual([
      [{groupId: 'g1', isAdmin: false}],
      [{groupId: 'g1', isAdmin: true}],
    ]);
  });

  it('fetches once for a member', async () => {
    resetState({group: MEMBER_GROUP});
    await render();
    expect(fetchCalls()).toEqual([[{groupId: 'g1', isAdmin: false}]]);
  });

  it('tags the screen with the group id', async () => {
    expect(has(await render(), 'group-announcements-screen-g1')).toBe(true);
  });
});

describe('GroupAnnouncementsScreen — subscription gate', () => {
  const expire = () =>
    Object.assign(mockTrial, {isActive: false, isExpired: true});

  it('shows an admin the expired banner, which opens the upgrade screen', async () => {
    expire();
    const root = await render();
    await pressID(root, 'announcements-subscription-expired-banner');
    expect(mockNavigate).toHaveBeenCalledWith('SubscriptionUpgrade', {
      groupId: 'g1',
      groupName: 'Test Group',
    });
    expect(texts(root)).toContain('Subscription expired — tap to renew');
  });

  it('counts an unexpired trial as active', async () => {
    Object.assign(mockTrial, {isInTrial: true, isActive: false});
    const root = await render();
    expect(has(root, 'announcements-subscription-expired-banner')).toBe(false);
  });

  it('counts an expired trial as inactive', async () => {
    Object.assign(mockTrial, {
      isInTrial: true,
      isActive: false,
      isExpired: true,
    });
    const root = await render();
    expect(has(root, 'announcements-subscription-expired-banner')).toBe(true);
  });

  it('counts a paid subscription as active even when the trial expired', async () => {
    Object.assign(mockTrial, {isExpired: true, isActive: true});
    const root = await render();
    expect(has(root, 'announcements-subscription-expired-banner')).toBe(false);
  });

  it('never shows a member the expired banner', async () => {
    resetState({group: MEMBER_GROUP});
    expire();
    const root = await render();
    expect(has(root, 'announcements-subscription-expired-banner')).toBe(false);
  });

  it('wraps the create button in the announcements feature tooltip', async () => {
    await render();
    expect(mockChildProps.FeatureTooltip).toMatchObject({
      featureId: 'announcements_create',
      title: 'Premium Feature: Announcements',
      description:
        'Send push notifications to all members instantly. Included in your subscription!',
    });
  });
});

describe('GroupAnnouncementsScreen — ask admin to upgrade', () => {
  const modal = () => mockChildProps.AskAdminUpgradeModal;

  it('shows the ask-admin button to a member even with an active subscription', async () => {
    resetState({group: MEMBER_GROUP});
    const root = await render();
    expect(texts(root)).toContain('Ask admin to enable announcements');
  });

  it('opens and closes the ask-admin modal', async () => {
    resetState({group: MEMBER_GROUP});
    const root = await render();
    expect(modal().visible).toBe(false);
    await pressID(root, 'announcements-ask-admin-upgrade-button');
    expect(modal()).toMatchObject({
      visible: true,
      groupId: 'g1',
      featureName: 'Announcements',
    });
    act(() => modal().onClose());
    expect(modal().visible).toBe(false);
  });

  it('names the first listed member who is an admin', async () => {
    resetState({
      group: {...MEMBER_GROUP, admins: ['a2', 'a1']},
      members: [
        {userId: 'm1', name: 'Member'},
        {userId: 'a1', name: 'Alex'},
        {userId: 'a2', name: 'Blair'},
      ],
    });
    await render();
    expect(modal().adminName).toBe('Alex');
  });

  it('passes no admin name when no admin is in the member list', async () => {
    resetState({group: MEMBER_GROUP, members: [{userId: 'm1', name: 'M'}]});
    await render();
    expect(modal().adminName).toBeUndefined();
  });

  it('passes no admin name when the admin has an empty name', async () => {
    resetState({group: MEMBER_GROUP, members: [{userId: 'other', name: ''}]});
    await render();
    expect(modal().adminName).toBeUndefined();
  });
});

describe('GroupAnnouncementsScreen — loading, empty and error states', () => {
  it('shows the empty message when there are no announcements', async () => {
    const root = await render();
    expect(byTestID(root, 'announcements-empty-list')[0]).toBeTruthy();
    expect(texts(root)).toContain('No announcements yet');
  });

  it('shows the loader once its own fetch has settled but the store is loading', async () => {
    resetState({status: 'loading'});
    const root = await render();
    expect(has(root, 'announcements-loader')).toBe(true);
    expect(has(root, 'group-announcements-list')).toBe(false);
  });

  it('shows the list with a refreshing spinner while its fetch is pending', async () => {
    resetState({status: 'loading'});
    mockResults['announcements/fetch'] = hangs;
    const root = await render();
    expect(has(root, 'announcements-loader')).toBe(false);
    expect(root.findByType(RefreshControl).props.refreshing).toBe(true);
  });

  it('shows the store error instead of the list and buttons', async () => {
    resetState({error: 'Network down', announcements: [announcement()]});
    const root = await render();
    expect(texts(root)).toContain('Error: Network down');
    expect(has(root, 'announcements-error-text')).toBe(true);
    expect(has(root, 'group-announcements-list')).toBe(false);
    expect(has(root, 'group-announcements-create-button')).toBe(false);
  });

  it('prefers the loader over the error', async () => {
    resetState({status: 'loading', error: 'Network down'});
    const root = await render();
    expect(has(root, 'announcements-loader')).toBe(true);
    expect(has(root, 'announcements-error-text')).toBe(false);
  });
});
