/**
 * The group data screens' callables against the normalized Firebase
 * operation log: GroupDataExport (exportGroupData) and AttendanceAnalytics
 * (getAttendanceAnalytics on load).
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7c-2,
 * reports): written and passing on the namespaced API, and must pass
 * unchanged after these screens move to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({params: {groupId: 'g1', groupName: 'G'}}),
}));
jest.mock('victory-native', () => ({
  VictoryChart: 'VictoryChart',
  VictoryLine: 'VictoryLine',
  VictoryBar: 'VictoryBar',
  VictoryAxis: 'VictoryAxis',
  VictoryTheme: {material: {}},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import {
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../../../__mocks__/firebase-modular/log';
import AttendanceAnalyticsScreen from '../AttendanceAnalyticsScreen';
import GroupDataExportScreen from '../GroupDataExportScreen';

const mount = async (element: React.ReactElement) => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(element);
  });
  return tree!;
};

beforeEach(() => {
  resetOpLog();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

it('GroupDataExportScreen exports the default sections by callable', async () => {
  seedCall('exportGroupData', {
    downloadUrl: 'https://x',
    expiresAt: '2026-12-08T00:00:00.000Z',
    exportId: 'e1',
    fileSizeBytes: 2048,
  });

  const tree = await mount(<GroupDataExportScreen />);
  const [button] = tree.root.findAll(
    n => n.props.onPress && n.props.onPress.name === 'handleExport',
  );
  await act(async () => {
    await button.props.onPress();
  });

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'exportGroupData',
      data: {
        groupId: 'g1',
        format: 'json',
        sections: [
          'members',
          'transactions',
          'meetings',
          'announcements',
          'milestones',
        ],
      },
    },
  ]);
});

it('AttendanceAnalyticsScreen loads six months by callable', async () => {
  seedCall('getAttendanceAnalytics', {
    groupId: 'g1',
    months: 6,
    meetings: [],
    byDayOfWeek: [],
    overallAvg: 0,
    computedAt: '2026-12-07T00:00:00.000Z',
  });

  await mount(<AttendanceAnalyticsScreen />);

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'getAttendanceAnalytics',
      data: {groupId: 'g1', months: 6},
    },
  ]);
  expect(Alert.alert).not.toHaveBeenCalled();
});
