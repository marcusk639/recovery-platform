/**
 * groupHealthSlice and dashboardSlice callables against the normalized
 * Firebase operation log: names and payloads.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * reports): written and passing on the namespaced API, and must pass
 * unchanged after the slices move to the modular API.
 */
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);

import {
  failNext,
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import {fetchDashboardMetrics, fetchEngagementMetrics} from '../dashboardSlice';
import {fetchGroupHealth} from '../groupHealthSlice';

const run = (thunk: any) => thunk(jest.fn(), () => ({}), undefined);

beforeEach(() => {
  resetOpLog();
});

it('the dashboard and group-health thunks call their callables', async () => {
  seedCall('getGroupDashboardMetrics', {
    periodStart: '2026-01-01T00:00:00.000Z',
    periodEnd: '2026-02-01T00:00:00.000Z',
  });

  const metrics = await run(
    fetchDashboardMetrics({groupId: 'g1', period: 'month'} as any),
  );
  await run(fetchEngagementMetrics({groupId: 'g1'}));
  await run(fetchGroupHealth({groupId: 'g1', months: 6} as any));

  expect(metrics.payload.periodStart).toBeInstanceOf(Date);
  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'getGroupDashboardMetrics',
      data: {groupId: 'g1', period: 'month'},
    },
    {op: 'call', path: 'getMemberEngagementMetrics', data: {groupId: 'g1'}},
    {
      op: 'call',
      path: 'getGroupHealthTimeSeries',
      data: {groupId: 'g1', months: 6},
    },
  ]);
});

it('a failed callable rejects with its message', async () => {
  failNext('call', new Error('boom'), 'getGroupHealthTimeSeries');

  const action = await run(fetchGroupHealth({groupId: 'g1', months: 3} as any));

  expect(action.payload).toBe('boom');
});
