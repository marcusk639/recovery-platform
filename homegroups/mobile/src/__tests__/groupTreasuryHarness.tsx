/**
 * Shared harness for the GroupTreasuryScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockState = {
  currentUser: {uid: string} | null;
  group: Record<string, unknown> | undefined;
  transactions: Record<string, unknown>[];
  stats: Record<string, unknown> | undefined;
  groupsStatus: string;
  transactionsStatus: string;
  treasuryStatus: string;
  groupsError: string | null;
  transactionsError: string | null;
  treasuryError: string | null;
  isTreasurerFromPosition: boolean;
  positions: {id: string; name: string; currentHolderId?: string}[];
  members: {userId: string; name?: string}[];
  pendingHandoffs: Record<string, unknown>[];
  acceptedHandoffs: Record<string, unknown>[];
  trial: {isInTrial: boolean; isActive: boolean; isExpired: boolean};
  trendsFlag: boolean;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: mockState.currentUser,
    }),
  ),
);
jest.mock('../hooks/useTrialStatus', () => ({
  useTrialStatus: () => ({...mockState.trial, daysRemaining: 0}),
}));
jest.mock('../config/featureFlags', () => ({
  get FEATURE_FLAGS() {
    return {SHOW_V4_ANALYTICS_TREASURY_TRENDS: mockState.trendsFlag};
  },
}));
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: () => mockState.group,
  selectGroupsStatus: () => mockState.groupsStatus,
  selectGroupsError: () => mockState.groupsError,
  fetchGroupById: jest.fn((id: string) => ({type: 'groups/fetchById', id})),
}));
jest.mock('../store/slices/transactionsSlice', () => ({
  selectGroupTransactions: () => mockState.transactions,
  selectTransactionsStatus: () => mockState.transactionsStatus,
  selectTransactionsError: () => mockState.transactionsError,
  fetchGroupTransactions: jest.fn((arg: unknown) => ({
    type: 'transactions/fetch',
    arg,
  })),
}));
jest.mock('../store/slices/treasurySlice', () => ({
  selectTreasuryStatsByGroupId: () => mockState.stats,
  selectTreasuryStatus: () => mockState.treasuryStatus,
  selectTreasuryError: () => mockState.treasuryError,
  fetchTreasuryStats: jest.fn((id: string) => ({type: 'treasury/fetch', id})),
  updatePrudentReserve: jest.fn((arg: unknown) => ({
    type: 'treasury/updateReserve',
    arg,
  })),
}));
jest.mock('../store/slices/servicePositionsSlice', () => ({
  selectIsTreasurerForGroup: () => mockState.isTreasurerFromPosition,
  selectServicePositionsByGroup: () => mockState.positions,
  fetchServicePositionsForGroup: jest.fn((id: string) => ({
    type: 'positions/fetch',
    id,
  })),
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: () => mockState.members,
}));
jest.mock('../store/slices/treasurerHandoffSlice', () => ({
  selectPendingHandoffsForUser: () => mockState.pendingHandoffs,
  selectAcceptedHandoffsForUser: () => mockState.acceptedHandoffs,
  fetchPendingHandoffsForUser: jest.fn((uid: string) => ({
    type: 'handoff/fetchPending',
    uid,
  })),
  fetchAcceptedHandoffsForUser: jest.fn((uid: string) => ({
    type: 'handoff/fetchAccepted',
    uid,
  })),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

// Children render nothing but record their latest props, so suites can assert
// what the screen hands them and drive their callbacks.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/subscription/FeatureTooltip',
  () =>
    ({children, ...props}: Record<string, any>) => {
      mockChildProps.FeatureTooltip = props;
      return children;
    },
);
jest.mock(
  '../components/treasury/EditTransactionModal',
  () => (props: Record<string, any>) => {
    mockChildProps.EditTransactionModal = props;
    return null;
  },
);
jest.mock(
  '../components/payments/AskAdminUpgradeModal',
  () => (props: Record<string, any>) => {
    mockChildProps.AskAdminUpgradeModal = props;
    return null;
  },
);

import GroupTreasuryScreen from '../screens/homegroup/GroupTreasuryScreen';
export {
  fetchTreasuryStats,
  updatePrudentReserve,
} from '../store/slices/treasurySlice';

export const ok = {unwrap: () => Promise.resolve()};
export const LAST_UPDATED = new Date(2026, 0, 15);

export const tx = (fields: Record<string, unknown>) => ({
  id: 't1',
  groupId: 'g1',
  type: 'income',
  amount: 10,
  category: '7th Tradition',
  description: 'Basket',
  createdBy: 'user1',
  createdAt: new Date(2026, 0, 10),
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Test Group'});
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.assign(mockState, {
    currentUser: {uid: 'user1'},
    group: {id: 'g1', name: 'Test Group', admins: ['other'], treasurers: []},
    transactions: [],
    stats: {
      balance: 100,
      prudentReserve: 200,
      monthlyIncome: 50,
      monthlyExpenses: 30,
      lastUpdated: LAST_UPDATED,
      groupId: 'g1',
    },
    groupsStatus: 'succeeded',
    transactionsStatus: 'succeeded',
    treasuryStatus: 'succeeded',
    groupsError: null,
    transactionsError: null,
    treasuryError: null,
    isTreasurerFromPosition: false,
    positions: [],
    members: [],
    pendingHandoffs: [],
    acceptedHandoffs: [],
    trial: {isInTrial: false, isActive: true, isExpired: false},
    trendsFlag: false,
    ...overrides,
  });
}

/** user1 is an admin of g1. */
export const asAdmin = (overrides: Partial<MockState> = {}) =>
  resetState({
    group: {id: 'g1', name: 'Test Group', admins: ['user1'], treasurers: []},
    ...overrides,
  });

/** user1 holds the Treasurer service position (not an admin). */
export const asTreasurer = (overrides: Partial<MockState> = {}) =>
  resetState({
    isTreasurerFromPosition: true,
    positions: [{id: 'pos-t', name: 'Treasurer', currentHolderId: 'user1'}],
    ...overrides,
  });

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupTreasuryScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupTreasuryScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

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

export async function pressID(root: ReactTestInstance, id: string) {
  const [node] = root.findAll(n => n.props.testID === id);
  await press(node);
}

export function dispatchedTypes() {
  return mockDispatch.mock.calls.map(c => c[0]?.type);
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
