import {StyleSheet} from 'react-native';
import {act, ReactTestInstance} from 'react-test-renderer';
import {
  alertMock,
  byTestID,
  deferred,
  dispatched,
  flush,
  metricsFetches,
  mockUnwrap,
  press,
  render,
  resetState,
  setUp,
  textOf,
} from '../../../__tests__/adminDashboardHarness';

// Characterization tests: the period selector and pull-to-refresh.
setUp();

const PERIODS = ['week', 'month', 'all_time'];
const button = (root: ReactTestInstance, p: string) =>
  byTestID(root, `dashboard-period-${p}`)[0];
const bg = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style).backgroundColor;
const labelStyle = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.findAll(n => n.type === 'Text')[0].props.style);
const activePeriods = (root: ReactTestInstance) =>
  PERIODS.filter(p => bg(button(root, p)) === '#1976D2');
const refreshControl = (root: ReactTestInstance) =>
  byTestID(root, 'admin-dashboard-scroll')[0].props.refreshControl;

describe('AdminDashboardScreen — period selector', () => {
  it('renders the three periods in order with their labels', async () => {
    const root = (await render()).root;
    const label = (p: string) =>
      textOf(button(root, p).findAll(n => n.type === 'Text')[0]);
    expect(PERIODS.map(label)).toEqual(['This Week', 'This Month', 'All Time']);
  });

  it('highlights This Month by default', async () => {
    const root = (await render()).root;
    expect(activePeriods(root)).toEqual(['month']);
    expect(labelStyle(button(root, 'month'))).toMatchObject({
      color: '#FFFFFF',
      fontWeight: '600',
    });
    expect(labelStyle(button(root, 'week'))).toMatchObject({
      color: '#757575',
      fontWeight: '500',
    });
  });

  it.each(PERIODS)('pressing %s loads it and highlights it', async p => {
    const root = (await render()).root;
    await press(button(root, p));
    expect(metricsFetches()).toEqual([
      {groupId: 'g1', period: 'month'},
      {groupId: 'g1', period: p},
    ]);
    expect(activePeriods(root)).toEqual([p]);
  });

  it('pressing the active period loads it again', async () => {
    const root = (await render()).root;
    await press(button(root, 'month'));
    expect(metricsFetches()).toHaveLength(2);
  });

  it('highlights the new period before its load settles', async () => {
    const root = (await render()).root;
    const pending = deferred();
    mockUnwrap.metrics = () => pending.promise;
    await press(button(root, 'week'));
    expect(activePeriods(root)).toEqual(['week']);
  });

  it('alerts a failed period load and keeps the new period', async () => {
    const root = (await render()).root;
    mockUnwrap.metrics = () => Promise.reject('Fake period failure');
    await press(button(root, 'all_time'));
    expect(alertMock()).toHaveBeenCalledWith('Error', 'Fake period failure');
    expect(activePeriods(root)).toEqual(['all_time']);
  });

  it('a period load does not show the refresh spinner', async () => {
    const root = (await render()).root;
    const pending = deferred();
    mockUnwrap.metrics = () => pending.promise;
    await press(button(root, 'week'));
    expect(refreshControl(root).props.refreshing).toBe(false);
  });

  it('stays visible in the error state', async () => {
    resetState({error: 'Fake failure text'});
    const root = (await render()).root;
    await press(button(root, 'week'));
    expect(metricsFetches()[1]).toEqual({groupId: 'g1', period: 'week'});
    expect(activePeriods(root)).toEqual(['week']);
  });
});

describe('AdminDashboardScreen — pull to refresh', () => {
  async function pull(root: ReactTestInstance) {
    await act(async () => {
      refreshControl(root).props.onRefresh();
      await flush();
    });
  }

  it('is not refreshing initially', async () => {
    const root = (await render()).root;
    expect(refreshControl(root).props.refreshing).toBe(false);
  });

  it('reloads the current period and spins until the load settles', async () => {
    const root = (await render()).root;
    await press(button(root, 'week'));
    const pending = deferred();
    mockUnwrap.metrics = () => pending.promise;
    await pull(root);
    expect(metricsFetches()[2]).toEqual({groupId: 'g1', period: 'week'});
    expect(refreshControl(root).props.refreshing).toBe(true);
    await act(async () => {
      pending.resolve();
      await flush();
    });
    expect(refreshControl(root).props.refreshing).toBe(false);
  });

  it('stops spinning and alerts when the refresh fails', async () => {
    const root = (await render()).root;
    const pending = deferred();
    mockUnwrap.metrics = () => pending.promise;
    await pull(root);
    expect(refreshControl(root).props.refreshing).toBe(true);
    await act(async () => {
      pending.reject(new Error('Fake refresh failure'));
      await flush();
    });
    expect(refreshControl(root).props.refreshing).toBe(false);
    expect(alertMock()).toHaveBeenCalledWith('Error', 'Fake refresh failure');
  });

  it('refreshes only the metrics, not engagement', async () => {
    const root = (await render()).root;
    await pull(root);
    expect(metricsFetches()).toHaveLength(2);
    expect(
      dispatched().filter(a => a.type === 'dashboard/fetchEngagement'),
    ).toHaveLength(1);
  });
});
