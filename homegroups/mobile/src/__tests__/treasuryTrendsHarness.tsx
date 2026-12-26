/**
 * Shared harness for the TreasuryTrendsScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated. Every amount and name below
 * is an obviously fake fixture.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {flush} from './treasuryTrendsQueries';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams, name: 'TreasuryTrends'}),
}));

/** Every getTreasuryTrends call lands here as (name, data). */
export const mockCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: (_functions: unknown, name: string) => (data: unknown) =>
    mockCallable(name, data),
}));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/firestore'),
);

// Victory components render as host nodes named after themselves, so suites
// can read the exact props (data, labels, widths) the screen hands them.
jest.mock('victory-native', () => ({
  VictoryChart: 'VictoryChart',
  VictoryLine: 'VictoryLine',
  VictoryBar: 'VictoryBar',
  VictoryPie: 'VictoryPie',
  VictoryAxis: 'VictoryAxis',
  VictoryArea: 'VictoryArea',
  VictoryGroup: 'VictoryGroup',
  VictoryTheme: {material: {name: 'material-theme'}},
}));
jest.mock('../services/reports/TreasuryExportService', () => ({
  TreasuryExportService: {exportAndShare: jest.fn(() => Promise.resolve())},
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import TreasuryTrendsScreen from '../screens/homegroup/TreasuryTrendsScreen';
import {TreasuryExportService} from '../services/reports/TreasuryExportService';
export {
  getOpLog,
  resetOpLog,
  seedQuery,
  Timestamp,
} from '../../__mocks__/firebase-modular/log';
import {resetOpLog} from '../../__mocks__/firebase-modular/log';

export const exportAndShare = TreasuryExportService.exportAndShare as jest.Mock;

export type Period = {
  label: string;
  income: number;
  expenses: number;
  net: number;
  runningBalance?: number | null;
};
export type Category = {
  category: string;
  total: number;
  percentage: number;
  type: 'income' | 'expense';
};

/** A getTreasuryTrends result; every figure is a fake fixture. */
export const result = (fields: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  granularity: 'monthly',
  periods: 6,
  trend: [] as Period[],
  expenseCategories: [] as Category[],
  incomeCategories: [] as Category[],
  currentBalance: 0,
  totalIncomeAllPeriods: 0,
  totalExpensesAllPeriods: 0,
  computedAt: '2026-12-01T00:00:00.000Z',
  ...fields,
});

export const period = (label: string, fields: Partial<Period> = {}) => ({
  label,
  income: 0,
  expenses: 0,
  net: 0,
  ...fields,
});

export const cat = (
  category: string,
  total: number,
  percentage: number,
  type: 'income' | 'expense' = 'expense',
): Category => ({category, total, percentage, type});

/** A callable answer the suite settles by hand, to see the loading state. */
export function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

/** Answers every getTreasuryTrends call with `data`. */
export const answer = (data: unknown) =>
  mockCallable.mockImplementation(() => Promise.resolve({data}));

/** The data argument of each getTreasuryTrends call, in order. */
export const calls = () =>
  mockCallable.mock.calls.map(([name, data]) => ({name, data}));

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TreasuryTrendsScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

/** Settles pending promises inside act (e.g. after resolving a deferred). */
export const settle = () =>
  act(async () => {
    await flush();
  });

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetOpLog();
    Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
    Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Fake Group'});
    answer(result());
    exportAndShare.mockImplementation(() => Promise.resolve());
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    act(() => mounted.splice(0).forEach(tree => tree.unmount()));
    jest.restoreAllMocks();
    jest.useRealTimers();
  });
}

export * from './treasuryTrendsQueries';
export {act};
