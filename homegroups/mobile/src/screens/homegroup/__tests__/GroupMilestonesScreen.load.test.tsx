import {ReactTestInstance} from 'react-test-renderer';
import {
  act,
  alertCalls,
  asAdmin,
  callsTo,
  deferred,
  doc,
  flush,
  has,
  hasText,
  logger,
  mockAuth,
  mockRouteParams,
  recent,
  render,
  renderPending,
  rerender,
  respond,
  seedMilestones,
  setUp,
  signIn,
} from '../../../__tests__/groupMilestonesHarness';

setUp();

const spinners = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator');
const refreshControl = (root: ReactTestInstance) =>
  root.findAll(
    n => n.props.testID === 'milestones-scroll' && n.props.refreshControl,
  )[0].props.refreshControl.props;

describe('GroupMilestonesScreen — first load', () => {
  it('shows only a gold spinner until getMilestones settles', async () => {
    const pending = deferred<unknown>();
    respond('getMilestones', () => pending.promise);
    const tree = renderPending();

    expect(spinners(tree.root)).toHaveLength(1);
    expect(spinners(tree.root)[0].props).toMatchObject({
      size: 'large',
      color: '#C9A84C',
    });
    expect(has(tree.root, 'milestones-scroll')).toBe(false);

    await act(async () => {
      pending.resolve({data: {all: [], upcoming: [], recent: []}});
      await flush();
    });
    expect(has(tree.root, 'milestones-scroll')).toBe(true);
    expect(spinners(tree.root)).toHaveLength(0);
  });

  it('asks getMilestones for the route group exactly once', async () => {
    await render();
    expect(callsTo('getMilestones')).toEqual([{groupId: 'g1'}]);
  });

  it('shows both sections empty when nothing comes back', async () => {
    const root = await render();
    expect(has(root, 'upcoming-milestones-section')).toBe(true);
    expect(has(root, 'recent-chips-section')).toBe(true);
    expect(hasText(root, 'Upcoming Milestones')).toBe(true);
    expect(hasText(root, 'Recent Chips')).toBe(true);
    expect(hasText(root, 'No milestones in the next 30 days')).toBe(true);
    expect(hasText(root, 'No chips recorded yet')).toBe(true);
  });

  it('alerts and logs a failed load, then shows the empty sections', async () => {
    const failure = new Error('boom');
    respond('getMilestones', () => Promise.reject(failure));
    const root = await render();

    expect(alertCalls()).toEqual([['Error', 'Failed to load milestones.']]);
    expect(logger.error).toHaveBeenCalledWith(
      'Error loading milestones',
      failure,
    );
    expect(spinners(root)).toHaveLength(0);
    expect(hasText(root, 'No milestones in the next 30 days')).toBe(true);
  });
});

describe('GroupMilestonesScreen — pull to refresh', () => {
  it('is idle once the first load is done', async () => {
    const root = await render();
    expect(refreshControl(root).refreshing).toBe(false);
  });

  it('refetches, shows the refresh spinner meanwhile, then the new data', async () => {
    const root = await render();
    const pending = deferred<unknown>();
    respond('getMilestones', () => pending.promise);

    await act(async () => {
      refreshControl(root).onRefresh();
      await flush();
    });
    expect(refreshControl(root).refreshing).toBe(true);
    expect(callsTo('getMilestones')).toEqual([
      {groupId: 'g1'},
      {groupId: 'g1'},
    ]);

    await act(async () => {
      pending.resolve({
        data: {all: [], upcoming: [doc()], recent: [recent()]},
      });
      await flush();
    });
    expect(refreshControl(root).refreshing).toBe(false);
    expect(has(root, 'upcoming-milestone-g1_uA')).toBe(true);
    expect(has(root, 'recent-chip-0')).toBe(true);
  });

  it('keeps the data it had when a refresh fails', async () => {
    seedMilestones({upcoming: [doc()]});
    const root = await render();
    respond('getMilestones', () => Promise.reject(new Error('offline')));

    await act(async () => {
      refreshControl(root).onRefresh();
      await flush();
    });
    expect(alertCalls()).toEqual([['Error', 'Failed to load milestones.']]);
    expect(refreshControl(root).refreshing).toBe(false);
    expect(has(root, 'upcoming-milestone-g1_uA')).toBe(true);
  });
});

describe('GroupMilestonesScreen — route changes', () => {
  it('does not refetch on a re-render for the same group', async () => {
    await render();
    await rerender();
    expect(callsTo('getMilestones')).toHaveLength(1);
  });

  it('refetches and re-checks admin rights when the group changes', async () => {
    const user = signIn(['g2']);
    const root = await render();
    expect(has(root, 'milestones-fab')).toBe(false);

    mockRouteParams.groupId = 'g2';
    await rerender();
    expect(callsTo('getMilestones')).toEqual([
      {groupId: 'g1'},
      {groupId: 'g2'},
    ]);
    expect(user.getIdTokenResult).toHaveBeenCalledTimes(2);
    expect(has(root, 'milestones-fab')).toBe(true);
  });
});

describe('GroupMilestonesScreen — admin detection', () => {
  it('treats a signed-out viewer as a member without reading a token', async () => {
    mockAuth.currentUser = null;
    const root = await render();
    expect(has(root, 'milestones-fab')).toBe(false);
    expect(callsTo('getMilestones')).toEqual([{groupId: 'g1'}]);
  });

  it('forces a fresh ID token', async () => {
    const user = asAdmin();
    await render();
    expect(user.getIdTokenResult).toHaveBeenCalledWith(true);
  });

  it('shows the add button to an admin of this group', async () => {
    asAdmin();
    const root = await render();
    expect(has(root, 'milestones-fab')).toBe(true);
  });

  it.each([
    ['no adminGroups claim', undefined],
    ['an empty adminGroups claim', []],
    ['admin of another group only', ['g2', 'g10']],
  ])('hides it with %s', async (_label, groups) => {
    signIn(groups);
    const root = await render();
    expect(has(root, 'milestones-fab')).toBe(false);
  });

  it('hides it, silently, when the token cannot be read', async () => {
    const user = asAdmin();
    user.getIdTokenResult.mockRejectedValue(new Error('token'));
    const root = await render();
    expect(has(root, 'milestones-fab')).toBe(false);
    expect(alertCalls()).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });
});
