/**
 * Shared harness for the AdminDashboardScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * Fixtures are obviously fake: one group 'g1' named 'Test Group', made-up
 * counts and amounts. Nothing here is real member or treasury data.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockState = {
  metrics: Record<string, unknown> | null;
  loading: boolean;
  error: string | null;
  engagementMetrics: Record<string, unknown> | null;
  engagementLoading: boolean;
};
export const mockState = {} as MockState;

/**
 * What each thunk's `.unwrap()` does. Suites swap these to make a load
 * reject or hang.
 */
export const mockUnwrap = {
  metrics: (() => Promise.resolve()) as () => Promise<unknown>,
  engagement: (() => Promise.resolve()) as () => Promise<unknown>,
};
export const mockDispatch = jest.fn((action: {type: string}) => {
  if (action.type === 'dashboard/fetchMetrics') {
    return {unwrap: () => mockUnwrap.metrics()};
  }
  if (action.type === 'dashboard/fetchEngagement') {
    return {unwrap: () => mockUnwrap.engagement()};
  }
  return action;
});

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/dashboardSlice', () => ({
  selectDashboardMetrics: () => mockState.metrics,
  selectDashboardLoading: () => mockState.loading,
  selectDashboardError: () => mockState.error,
  selectEngagementMetrics: () => mockState.engagementMetrics,
  selectEngagementLoading: () => mockState.engagementLoading,
  fetchDashboardMetrics: jest.fn((arg: unknown) => ({
    type: 'dashboard/fetchMetrics',
    arg,
  })),
  fetchEngagementMetrics: jest.fn((arg: unknown) => ({
    type: 'dashboard/fetchEngagement',
    arg,
  })),
  clearDashboard: jest.fn(() => ({type: 'dashboard/clear'})),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import AdminDashboardScreen from '../screens/homegroup/AdminDashboardScreen';

/** 2026-01-15 23:30 UTC: a different calendar hour in every pinned zone. */
export const COMPUTED_AT = new Date(Date.UTC(2026, 0, 15, 23, 30));

/** Every figure distinct so a swapped field is caught. */
export const metricsFixture = (fields: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  period: 'month',
  periodStart: new Date(Date.UTC(2026, 0, 1)),
  periodEnd: new Date(Date.UTC(2026, 0, 31)),
  messageCount: 11,
  announcementCount: 12,
  totalMembers: 13,
  activeMembers: 14,
  newMembers: 15,
  membersLeft: 16,
  memberEngagementRate: 0.175,
  treasuryBalance: 123.4,
  periodIncome: 56.75,
  periodExpenses: 7,
  transactionCount: 19,
  meetingsHeld: 21,
  meetingsCancelled: 22,
  averageAttendance: 23,
  totalAttendance: 24,
  computedAt: COMPUTED_AT,
  ...fields,
});

export const engagementFixture = (fields: Record<string, unknown> = {}) => ({
  groupId: 'g1',
  totalMembers: 10,
  windows: [
    {windowDays: 30, activeCount: 3, totalMembers: 10, percentage: 30},
    {windowDays: 60, activeCount: 5, totalMembers: 10, percentage: 50},
    {windowDays: 90, activeCount: 12, totalMembers: 10, percentage: 120},
  ],
  computedAt: '2026-01-15T23:30:00.000Z',
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  mockUnwrap.metrics = () => Promise.resolve();
  mockUnwrap.engagement = () => Promise.resolve();
  Object.assign(mockState, {
    metrics: metricsFixture(),
    loading: false,
    error: null,
    engagementMetrics: engagementFixture(),
    engagementLoading: false,
    ...overrides,
  });
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AdminDashboardScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<AdminDashboardScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

/** Registers the per-test reset, the Alert spy and unmounting. */
export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export const alertMock = () => Alert.alert as unknown as jest.Mock;

/** The actions dispatched so far, by type (thunk args included). */
export const dispatched = () =>
  mockDispatch.mock.calls.map(([action]) => action as {type: string});

export const metricsFetches = () =>
  dispatched()
    .filter(a => a.type === 'dashboard/fetchMetrics')
    .map(a => (a as unknown as {arg: unknown}).arg);

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id && typeof n.type === 'string');

export const has = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id).length > 0;

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];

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

export async function press(node: ReactTestInstance) {
  await act(async () => {
    pressableOf(node).props.onPress();
    await flush();
  });
}

/** The section card whose title Text reads `title`. */
export function sectionOf(root: ReactTestInstance, title: string) {
  const header = textNode(root, title);
  if (!header) {
    throw new Error(`no section titled ${title}`);
  }
  // Text -> sectionHeader View -> section View (skipping composite wrappers).
  return hostViewAbove(hostViewAbove(header));
}

function hostViewAbove(node: ReactTestInstance): ReactTestInstance {
  let current = node.parent;
  while (current && current.type !== 'View') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no View ancestor');
  }
  return current;
}

/** A promise the test settles by hand. */
export function deferred() {
  let resolve!: (v?: unknown) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

/**
 * Runs the device's local-time calls in `timeZone`. Setting process.env.TZ
 * inside a spec has no effect (Jest's sandbox copies process.env), so the
 * zone is injected into toLocaleTimeString instead. Call it from a test or a
 * beforeEach: setUp's afterEach restores the spy.
 */
export function useZone(timeZone: string) {
  const real = Date.prototype.toLocaleTimeString;
  jest
    .spyOn(Date.prototype, 'toLocaleTimeString')
    .mockImplementation(function (
      this: Date,
      locales?: Intl.LocalesArgument,
      options?: Intl.DateTimeFormatOptions,
    ) {
      return real.call(this, locales, {timeZone, ...options});
    });
}
