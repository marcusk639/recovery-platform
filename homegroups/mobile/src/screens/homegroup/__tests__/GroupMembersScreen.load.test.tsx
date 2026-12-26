/**
 * GroupMembersScreen: what it loads, the refresh, the loading branch and the
 * error alert.
 */
import {
  alertSpy,
  dispatchedTypes,
  fetchGroupMembers,
  fetchServicePositionsForGroup,
  member,
  mockRouteParams,
  mockState,
  mockUnwrap,
  render,
  rerender,
  selectGroupById,
  selectMembersByGroupId,
  selectServicePositionsForGroup,
  setUp,
  act,
} from '../../../__tests__/groupMembersHarness';
import {
  flush,
  has,
  hasText,
  refreshControl,
} from '../../../__tests__/groupMembersQueries';

setUp();

/** A promise this test settles by hand. */
function deferred() {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

const spinnerShown = (root: Parameters<typeof has>[0]) =>
  root.findAll(n => n.type === 'ActivityIndicator').length > 0;

describe('loading data', () => {
  it('fetches the route group members and service positions on mount', async () => {
    await render();

    expect(fetchGroupMembers).toHaveBeenCalledWith('g1');
    expect(fetchServicePositionsForGroup).toHaveBeenCalledWith('g1');
    expect(dispatchedTypes()).toEqual(['members/fetch', 'positions/fetch']);
  });

  it('uses the route groupId for every fetch, selector and the screen testID', async () => {
    mockRouteParams.groupId = 'g-other';
    const tree = await render();

    expect(fetchGroupMembers).toHaveBeenCalledWith('g-other');
    expect(fetchServicePositionsForGroup).toHaveBeenCalledWith('g-other');
    expect(selectMembersByGroupId).toHaveBeenCalledWith({}, 'g-other');
    expect(selectGroupById).toHaveBeenCalledWith({}, 'g-other');
    expect(selectServicePositionsForGroup).toHaveBeenCalledWith({}, 'g-other');
    expect(has(tree.root, 'group-members-screen-g-other')).toBe(true);
  });

  it('does not refetch on a plain re-render', async () => {
    const tree = await render();
    await rerender(tree);

    expect(dispatchedTypes()).toEqual(['members/fetch', 'positions/fetch']);
  });

  it('swallows a failed fetch: no alert, and the refresh indicator clears', async () => {
    mockUnwrap['members/fetch'] = () => Promise.reject('members failed');
    mockUnwrap['positions/fetch'] = () => Promise.reject('positions failed');
    const tree = await render();

    expect(alertSpy).not.toHaveBeenCalled();
    expect(refreshControl(tree.root).refreshing).toBe(false);
  });
});

describe('the refresh control', () => {
  it('shows refreshing while either fetch is pending, then clears', async () => {
    const members = deferred();
    mockUnwrap['members/fetch'] = () => members.promise;
    const tree = await render();

    expect(refreshControl(tree.root).refreshing).toBe(true);

    await act(async () => {
      members.resolve();
      await flush();
    });
    expect(refreshControl(tree.root).refreshing).toBe(false);
  });

  it('clears refreshing when a pending fetch rejects', async () => {
    const positions = deferred();
    mockUnwrap['positions/fetch'] = () => positions.promise;
    const tree = await render();

    await act(async () => {
      positions.reject('nope');
      await flush();
    });
    expect(refreshControl(tree.root).refreshing).toBe(false);
  });

  it('pulling to refresh fetches both again for the route group', async () => {
    const tree = await render();
    await act(async () => {
      await refreshControl(tree.root).onRefresh();
      await flush();
    });

    expect(dispatchedTypes()).toEqual([
      'members/fetch',
      'positions/fetch',
      'members/fetch',
      'positions/fetch',
    ]);
    expect(fetchGroupMembers).toHaveBeenLastCalledWith('g1');
  });
});

describe('the loading branch', () => {
  it('shows the list, not the spinner, when nothing is loading', async () => {
    const tree = await render();

    expect(spinnerShown(tree.root)).toBe(false);
    expect(has(tree.root, 'group-members-screen-g1')).toBe(true);
    expect(has(tree.root, 'group-members-list')).toBe(true);
  });

  it.each([
    ['members', {membersStatus: 'loading'}],
    ['groups', {groupsStatus: 'loading'}],
  ])(
    'with %s loading, shows the list while its own refresh runs',
    async (_label, status) => {
      Object.assign(mockState, status);
      mockUnwrap['members/fetch'] = () => new Promise(() => {});
      const tree = await render();

      expect(spinnerShown(tree.root)).toBe(false);
      expect(has(tree.root, 'group-members-screen-g1')).toBe(true);
    },
  );

  it.each([
    ['members', {membersStatus: 'loading'}],
    ['groups', {groupsStatus: 'loading'}],
  ])(
    'with %s still loading after the refresh, shows only the spinner',
    async (_label, status) => {
      Object.assign(mockState, status);
      const tree = await render();

      expect(spinnerShown(tree.root)).toBe(true);
      expect(has(tree.root, 'group-members-screen-g1')).toBe(false);
      expect(has(tree.root, 'group-members-list')).toBe(false);
    },
  );

  it.each(['idle', 'failed', 'succeeded'])(
    'treats a %s status as not loading',
    async status => {
      Object.assign(mockState, {membersStatus: status, groupsStatus: status});
      const tree = await render();

      expect(spinnerShown(tree.root)).toBe(false);
    },
  );
});

describe('the error alert', () => {
  it('alerts the members error once', async () => {
    mockState.membersError = 'Could not load members';
    const tree = await render();
    await rerender(tree);

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(alertSpy).toHaveBeenCalledWith('Error', 'Could not load members');
  });

  it('alerts again when the error changes', async () => {
    mockState.membersError = 'First error';
    const tree = await render();
    mockState.membersError = 'Second error';
    await rerender(tree);

    expect(alertSpy.mock.calls).toEqual([
      ['Error', 'First error'],
      ['Error', 'Second error'],
    ]);
  });

  it.each([null, ''])('does not alert for a %p error', async error => {
    mockState.membersError = error;
    await render();

    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('still renders the list beside the error', async () => {
    mockState.membersError = 'Could not load members';
    mockState.members = [member('alpha')];
    const tree = await render();

    expect(hasText(tree.root, 'Member alpha')).toBe(true);
  });
});
