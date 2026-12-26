/**
 * Shared harness for the TreasuryReportScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated. Every name and amount is a
 * fake fixture.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));
// One stable object, like React Navigation's, so the screen's effect deps
// do not change on every render.
const mockNavigation = {
  navigate: (...args: unknown[]) => mockNavigate(...args),
  goBack: jest.fn(),
};

export type MockState = {
  currentUser: {uid: string; displayName?: string | null} | null;
  group: Record<string, unknown> | undefined;
  isTreasurerFromPosition: boolean;
  trial: {isInTrial: boolean; isActive: boolean; isExpired: boolean};
};
export const mockState = {} as MockState;

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: mockState.currentUser,
    }),
  ),
);
export const mockUseTrialStatus = jest.fn();
jest.mock('../hooks/useTrialStatus', () => ({
  useTrialStatus: (groupId: string) => {
    mockUseTrialStatus(groupId);
    return {...mockState.trial, daysRemaining: 0};
  },
}));
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
}));
export const mockSelectGroupById = jest.fn();
export const mockSelectIsTreasurer = jest.fn();
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (...args: unknown[]) => {
    mockSelectGroupById(...args);
    return mockState.group;
  },
}));
jest.mock('../store/slices/servicePositionsSlice', () => ({
  selectIsTreasurerForGroup: (...args: unknown[]) => {
    mockSelectIsTreasurer(...args);
    return mockState.isTreasurerFromPosition;
  },
}));
jest.mock('../models/TreasuryModel', () => ({
  TreasuryModel: {
    generateReport: jest.fn(),
    getSavedReports: jest.fn(),
    saveReport: jest.fn(),
  },
}));
jest.mock('../services/reports/TreasuryReportService', () => ({
  TreasuryReportService: {
    shareAsText: jest.fn(),
    shareAsPDF: jest.fn(),
  },
}));
jest.mock('react-native-html-to-pdf', () => ({generatePDF: jest.fn()}));
jest.mock('../utils/crashlytics', () => ({logError: jest.fn()}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import TreasuryReportScreen from '../screens/homegroup/TreasuryReportScreen';
export {TreasuryModel} from '../models/TreasuryModel';
export {TreasuryReportService} from '../services/reports/TreasuryReportService';
export {logError} from '../utils/crashlytics';

/** Local-time date; month is 1-based to keep fixtures readable. */
export const d = (y: number, m: number, day: number, h = 0, min = 0) =>
  new Date(y, m - 1, day, h, min);

export const tx = (fields: Record<string, unknown>) => ({
  id: 't1',
  groupId: 'g1',
  type: 'income',
  amount: 10,
  category: '7th Tradition',
  description: 'Basket',
  createdBy: 'user1',
  createdAt: d(2026, 3, 10),
  ...fields,
});

/** A generated (unsaved) report for March 2026. */
export const report = (fields: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  startDate: d(2026, 3, 1),
  endDate: new Date(2026, 2, 31, 23, 59, 59, 999),
  startingBalance: 100,
  endingBalance: 150.5,
  totalIncome: 75.25,
  totalExpenses: 24.75,
  incomeByCategory: {'7th Tradition': 60.25, 'Literature Sales': 15},
  expensesByCategory: {Rent: 20, Coffee: 4.75},
  transactions: [],
  prudentReserve: 50,
  ...fields,
});

/** A saved report for January 2026, saved on Feb 3. */
export const savedReport = (fields: Record<string, unknown> = {}) =>
  report({
    id: 'saved-1',
    startDate: d(2026, 1, 1),
    endDate: new Date(2026, 0, 31, 23, 59, 59, 999),
    createdBy: 'user1',
    createdAt: d(2026, 2, 3, 9, 30),
    startingBalance: 10,
    endingBalance: 20,
    ...fields,
  });

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  Object.assign(mockState, {
    currentUser: {uid: 'user1', displayName: 'Test Treasurer'},
    group: {id: 'g1', name: 'Test Group', admins: ['user1'], treasurers: []},
    isTreasurerFromPosition: false,
    trial: {isInTrial: false, isActive: true, isExpired: false},
    ...overrides,
  });
}

/** Fakes only Date, pinned to `now`; promises and timers stay real. */
export function fakeClock(now: Date) {
  jest.useFakeTimers({
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
  jest.setSystemTime(now);
}

/** Mar 15 2026, 2:05 PM local time. */
export const NOW = d(2026, 3, 15, 14, 5);

jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TreasuryReportScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const hasText = (root: ReactTestInstance, text: string) =>
  texts(root).includes(text);

export const textNode = (root: ReactTestInstance, text: string) => {
  const node = root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];
  if (!node) {
    throw new Error(`no Text "${text}"`);
  }
  return node;
};

/** Flattened style of a node, as RN would apply it. */
export const styleOf = (node: ReactTestInstance) =>
  Object.assign({}, ...[node.props.style].flat(Infinity).filter(Boolean));

export const icons = (root: ReactTestInstance, name: string) =>
  root.findAll(n => n.type === 'Icon' && n.props.name === name);

export const spinners = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator');

/** The nearest pressable ancestor (one with an onPress) of a node. */
export function pressableOf(node: ReactTestInstance): ReactTestInstance {
  let current: ReactTestInstance | null = node;
  while (current && typeof current.props.onPress !== 'function') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no pressable ancestor');
  }
  return current;
}

/** Presses like a finger would: a disabled pressable is an error, not a no-op. */
export async function press(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    await pressable.props.onPress();
    await flush();
  });
}

/** Presses without awaiting the handler, for work left pending on purpose. */
export async function startPress(node: ReactTestInstance) {
  const pressable = pressableOf(node);
  if (pressable.props.disabled) {
    throw new Error('pressed a disabled control');
  }
  await act(async () => {
    pressable.props.onPress();
    await flush();
  });
}

export const pressText = async (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

export const pressIcon = async (root: ReactTestInstance, name: string) =>
  press(icons(root, name)[0]);

export const nextButton = (root: ReactTestInstance) =>
  pressableOf(icons(root, 'chevron-right')[0]);

export function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

export const alertSpy = () => Alert.alert as jest.Mock;

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    fakeClock(NOW);
    resetState();
    const {TreasuryModel: model} = jest.requireMock('../models/TreasuryModel');
    model.generateReport.mockResolvedValue(report());
    model.getSavedReports.mockResolvedValue([]);
    model.saveReport.mockResolvedValue({});
  });
  afterEach(() => {
    unmountAll();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
