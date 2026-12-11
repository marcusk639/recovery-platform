/**
 * TreasuryTrendsScreen's getTreasuryTrends callable and its CSV export query
 * against the normalized Firebase operation log.
 *
 * Characterization for the React Native 0.88 upgrade (plan Task 7a, money):
 * written and passing on the namespaced API, and must pass unchanged after the
 * screen moves to the modular API.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
  useRoute: () => ({
    params: {groupId: 'g1', groupName: 'Test Group'},
    name: 'TreasuryTrends',
  }),
}));
jest.mock('victory-native', () => {
  const Stub = () => null;
  return {
    VictoryChart: Stub,
    VictoryLine: Stub,
    VictoryBar: Stub,
    VictoryPie: Stub,
    VictoryAxis: Stub,
    VictoryArea: Stub,
    VictoryGroup: Stub,
    VictoryTheme: {material: {}},
  };
});
jest.mock('../../../services/reports/TreasuryExportService', () => ({
  TreasuryExportService: {exportAndShare: jest.fn(() => Promise.resolve())},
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
import {TreasuryExportService} from '../../../services/reports/TreasuryExportService';
import TreasuryTrendsScreen from '../TreasuryTrendsScreen';

beforeEach(() => {
  resetOpLog();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  seedCall('getTreasuryTrends', {
    groupId: 'g1',
    granularity: 'monthly',
    periods: 6,
    trend: [],
    expenseCategories: [],
    incomeCategories: [],
    currentBalance: 0,
    totalIncomeAllPeriods: 0,
    totalExpensesAllPeriods: 0,
    computedAt: '2026-12-01T00:00:00.000Z',
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

const render = async () => {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TreasuryTrendsScreen />);
  });
  return tree!;
};

it('loads six monthly periods of trends for the group', async () => {
  await render();

  expect(getOpLog()).toEqual([
    {
      op: 'call',
      path: 'getTreasuryTrends',
      data: {groupId: 'g1', granularity: 'monthly', periods: 6},
    },
  ]);
});

it('export reads the group transactions from the start of the range, oldest first', async () => {
  const tree = await render();
  resetOpLog();

  await act(async () => {
    await tree.root
      .findByProps({testID: 'treasury-export-csv-btn'})
      .props.onPress();
  });

  const log = getOpLog();
  expect(log).toEqual([
    {
      op: 'getDocs',
      path: 'transactions',
      constraints: [
        ['where', 'groupId', '==', 'g1'],
        ['where', 'createdAt', '>=', expect.any(Date)],
        ['orderBy', 'createdAt', 'asc'],
      ],
    },
  ]);
  const rangeStart = log[0].constraints![1][3] as Date;
  const expected = new Date();
  expected.setMonth(expected.getMonth() - 6);
  expected.setDate(1);
  expected.setHours(0, 0, 0, 0);
  expect(rangeStart.getTime()).toBe(expected.getTime());
  expect(TreasuryExportService.exportAndShare).toHaveBeenCalledWith(
    [],
    'Test Group',
    'Last 6 Months',
  );
});
