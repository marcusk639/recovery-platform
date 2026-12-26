import {
  alertMock,
  byTestID,
  deferred,
  dispatched,
  has,
  metricsFetches,
  mockRouteParams,
  mockState,
  mockUnwrap,
  press,
  render,
  rerender,
  resetState,
  setUp,
  textNode,
  texts,
} from '../../../__tests__/adminDashboardHarness';

// Characterization tests: what the screen loads on mount, and how it reports
// a failed load.
setUp();

describe('AdminDashboardScreen — loading on mount', () => {
  it('clears the dashboard, then loads this month and the engagement data', async () => {
    await render();
    expect(dispatched()).toEqual([
      {type: 'dashboard/clear'},
      {type: 'dashboard/fetchMetrics', arg: {groupId: 'g1', period: 'month'}},
      {type: 'dashboard/fetchEngagement', arg: {groupId: 'g1'}},
    ]);
  });

  it('passes the route groupId to both loads', async () => {
    mockRouteParams.groupId = 'g2';
    await render();
    expect(metricsFetches()).toEqual([{groupId: 'g2', period: 'month'}]);
    expect(dispatched()[2]).toEqual({
      type: 'dashboard/fetchEngagement',
      arg: {groupId: 'g2'},
    });
  });

  it('reloads everything for a new groupId, keeping the chosen period', async () => {
    const tree = await render();
    await press(byTestID(tree.root, 'dashboard-period-week')[0]);
    mockRouteParams.groupId = 'g3';
    await rerender(tree);
    expect(dispatched().slice(-3)).toEqual([
      {type: 'dashboard/clear'},
      {type: 'dashboard/fetchMetrics', arg: {groupId: 'g3', period: 'week'}},
      {type: 'dashboard/fetchEngagement', arg: {groupId: 'g3'}},
    ]);
  });

  it('does not clear or refetch engagement when only the period changes', async () => {
    const tree = await render();
    await press(byTestID(tree.root, 'dashboard-period-all_time')[0]);
    await rerender(tree);
    const types = dispatched().map(a => a.type);
    expect(types.filter(t => t === 'dashboard/clear')).toHaveLength(1);
    expect(types.filter(t => t === 'dashboard/fetchEngagement')).toHaveLength(
      1,
    );
  });

  it('does not reload on a re-render with the same groupId', async () => {
    const tree = await render();
    await rerender(tree);
    expect(dispatched()).toHaveLength(3);
  });
});

describe('AdminDashboardScreen — who can see it', () => {
  // The screen does no role check of its own: the only gate is that
  // GroupOverview shows the Admin Dashboard button to admins, and the
  // callables decide what data comes back. Whoever reaches the route sees
  // every section the store holds, treasury figures included.
  it('renders every section from route params and store data alone', async () => {
    const root = (await render()).root;
    for (const title of [
      'Activity',
      'Members',
      'Treasury',
      'Meetings',
      'Member Engagement',
    ]) {
      expect(textNode(root, title)).toBeDefined();
    }
    expect(texts(root)).toContain('$123.40');
  });
});

describe('AdminDashboardScreen — loading states', () => {
  it('shows only the full-screen spinner while loading with no metrics', async () => {
    resetState({loading: true, metrics: null});
    const root = (await render()).root;
    expect(texts(root)).toEqual(['Loading dashboard...']);
    const spinners = root.findAll(n => n.type === 'ActivityIndicator');
    expect(spinners).toHaveLength(1);
    expect(spinners[0].props).toMatchObject({size: 'large', color: '#1976D2'});
    expect(has(root, 'dashboard-period-month')).toBe(false);
    expect(has(root, 'admin-dashboard-scroll')).toBe(false);
  });

  it('keeps the metrics and adds an inline spinner while reloading', async () => {
    resetState({loading: true});
    const root = (await render()).root;
    const scroll = byTestID(root, 'admin-dashboard-scroll')[0];
    const first = scroll.findAll(n => n.type === 'ActivityIndicator')[0];
    expect(first.props).toMatchObject({size: 'small', color: '#1976D2'});
    expect(textNode(root, 'Activity')).toBeDefined();
    expect(texts(root)).not.toContain('No data available');
  });

  it('has no inline spinner when not loading', async () => {
    resetState({engagementMetrics: null});
    const root = (await render()).root;
    expect(root.findAll(n => n.type === 'ActivityIndicator')).toHaveLength(0);
  });

  it('shows the empty state when there are no metrics and no load', async () => {
    resetState({metrics: null});
    const root = (await render()).root;
    expect(texts(root)).toContain('No data available');
    expect(textNode(root, 'Activity')).toBeUndefined();
    expect(has(root, 'donation-callout')).toBe(true);
    expect(has(root, 'dashboard-period-week')).toBe(true);
  });

  it('shows no empty state when metrics are present', async () => {
    const root = (await render()).root;
    expect(texts(root)).not.toContain('No data available');
  });
});

describe('AdminDashboardScreen — error state', () => {
  it('replaces the scroll view with the error and a Retry button', async () => {
    resetState({error: 'Fake failure text'});
    const root = (await render()).root;
    expect(has(root, 'admin-dashboard-scroll')).toBe(false);
    expect(has(root, 'donation-callout')).toBe(false);
    expect(textNode(root, 'Activity')).toBeUndefined();
    expect(texts(root)).toEqual([
      'This Week',
      'This Month',
      'All Time',
      'Fake failure text',
      'Retry',
    ]);
    const icon = root.findAll(n => n.type === 'Icon')[0];
    expect(icon.props).toMatchObject({
      name: 'alert-circle-outline',
      size: 40,
      color: '#D32F2F',
    });
  });

  it('shows the error even while loading with metrics', async () => {
    resetState({error: 'Fake failure text', loading: true});
    const root = (await render()).root;
    expect(texts(root)).toContain('Fake failure text');
    expect(has(root, 'admin-dashboard-scroll')).toBe(false);
  });

  it('Retry reloads the current period without clearing', async () => {
    resetState({error: 'Fake failure text'});
    const tree = await render();
    await press(byTestID(tree.root, 'dashboard-period-week')[0]);
    await press(textNode(tree.root, 'Retry'));
    expect(metricsFetches()).toEqual([
      {groupId: 'g1', period: 'month'},
      {groupId: 'g1', period: 'week'},
      {groupId: 'g1', period: 'week'},
    ]);
    const types = dispatched().map(a => a.type);
    expect(types.filter(t => t === 'dashboard/clear')).toHaveLength(1);
    expect(types.filter(t => t === 'dashboard/fetchEngagement')).toHaveLength(
      1,
    );
  });

  it('an empty error string is not an error state', async () => {
    resetState({error: ''});
    const root = (await render()).root;
    expect(has(root, 'admin-dashboard-scroll')).toBe(true);
    expect(texts(root)).not.toContain('Retry');
  });
});

describe('AdminDashboardScreen — failed load alerts', () => {
  it('alerts the message of a rejected Error', async () => {
    mockUnwrap.metrics = () => Promise.reject(new Error('Fake error message'));
    await render();
    expect(alertMock()).toHaveBeenCalledTimes(1);
    expect(alertMock()).toHaveBeenCalledWith('Error', 'Fake error message');
  });

  it('alerts a rejected string as is', async () => {
    mockUnwrap.metrics = () => Promise.reject('Fake rejected string');
    await render();
    expect(alertMock()).toHaveBeenCalledWith('Error', 'Fake rejected string');
  });

  it('alerts an empty rejected string as an empty message', async () => {
    mockUnwrap.metrics = () => Promise.reject('');
    await render();
    expect(alertMock()).toHaveBeenCalledWith('Error', '');
  });

  it('falls back to the default text for anything else', async () => {
    mockUnwrap.metrics = () => Promise.reject({message: 'not an Error'});
    await render();
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to load dashboard metrics.',
    );
  });

  it('falls back to the default text for undefined', async () => {
    mockUnwrap.metrics = () => Promise.reject(undefined);
    await render();
    expect(alertMock()).toHaveBeenCalledWith(
      'Error',
      'Failed to load dashboard metrics.',
    );
  });

  it('swallows an engagement failure without an alert', async () => {
    mockUnwrap.engagement = () => Promise.reject(new Error('Fake engagement'));
    const root = (await render()).root;
    expect(alertMock()).not.toHaveBeenCalled();
    expect(textNode(root, 'Member Engagement')).toBeDefined();
  });

  it('does not alert while the load is still pending', async () => {
    const pending = deferred();
    mockUnwrap.metrics = () => pending.promise;
    await render();
    expect(alertMock()).not.toHaveBeenCalled();
    expect(mockState.error).toBeNull();
  });

  it('does not alert on a successful load', async () => {
    await render();
    expect(alertMock()).not.toHaveBeenCalled();
  });
});
