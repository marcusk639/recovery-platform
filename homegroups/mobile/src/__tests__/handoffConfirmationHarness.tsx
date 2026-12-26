/**
 * Shared harness for the HandoffConfirmationScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * Selectors read keyed maps (handoff by id, stats and group by group id), so a
 * screen that passes the wrong id to a selector sees nothing.
 */
import React from 'react';
import {Alert, AlertButton, StyleSheet} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';

export const mockNavigate = jest.fn();
export const mockGoBack = jest.fn();
export const mockPopTo = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: mockGoBack,
    popTo: mockPopTo,
  }),
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockState = {
  handoffs: Record<string, Record<string, unknown> | undefined>;
  status: string;
  stats: Record<string, Record<string, unknown> | undefined>;
  groups: Record<string, Record<string, unknown> | undefined>;
  insets: {top: number; bottom: number};
};
export const mockState = {} as MockState;

/** What `dispatch(thunk).unwrap()` resolves or rejects with, per action type. */
export const mockUnwrap: Record<string, () => Promise<unknown>> = {};
export const mockDispatch = jest.fn((action: {type: string}) => ({
  unwrap: () => (mockUnwrap[action.type] ?? (() => Promise.resolve()))(),
}));

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/treasurerHandoffSlice', () => ({
  selectHandoffById: (_s: object, id: string) => mockState.handoffs[id],
  selectHandoffStatus: () => mockState.status,
  fetchHandoffById: jest.fn((arg: unknown) => ({type: 'handoff/fetch', arg})),
  completeHandoff: jest.fn((arg: unknown) => ({type: 'handoff/complete', arg})),
  cancelHandoff: jest.fn((arg: unknown) => ({type: 'handoff/cancel', arg})),
}));
jest.mock('../store/slices/treasurySlice', () => ({
  selectTreasuryStatsByGroupId: (_s: object, groupId: string) =>
    mockState.stats[groupId],
  fetchTreasuryStats: jest.fn((id: string) => ({type: 'treasury/fetch', id})),
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (_s: object, groupId: string) => mockState.groups[groupId],
}));
jest.mock('../hooks/useModalInsets', () => ({
  useModalInsets: () => mockState.insets,
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import HandoffConfirmationScreen from '../screens/homegroup/HandoffConfirmationScreen';
export {
  fetchHandoffById,
  completeHandoff,
  cancelHandoff,
} from '../store/slices/treasurerHandoffSlice';
export {fetchTreasuryStats} from '../store/slices/treasurySlice';
export {AsyncStorage};

export const UPSELL_KEY = 'handoff_upsell_dismissed_at';
export const DAY_MS = 24 * 60 * 60 * 1000;
export const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();

/** Fake people only: no real names in fixtures. */
export const handoffFixture = (fields: Record<string, unknown> = {}) => ({
  id: 'h1',
  groupId: 'g1',
  positionId: 'pos-1',
  previousTreasurerId: 'user-old',
  previousTreasurerName: 'Alex Example',
  newTreasurerId: 'user-new',
  newTreasurerName: 'Bailey Sample',
  balanceAtHandoff: 100,
  prudentReserveAtHandoff: 50,
  status: 'accepted',
  createdAt: new Date(2026, 0, 10, 9, 5),
  acceptedAt: new Date(2026, 0, 12, 14, 30),
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {
    groupId: 'g1',
    groupName: 'Test Group',
    handoffId: 'h1',
  });
  Object.keys(mockUnwrap).forEach(k => delete mockUnwrap[k]);
  Object.assign(mockState, {
    handoffs: {h1: handoffFixture()},
    status: 'succeeded',
    stats: {g1: {groupId: 'g1', balance: 100, prudentReserve: 50}},
    groups: {g1: {id: 'g1', name: 'Test Group', isClaimed: true}},
    insets: {top: 0, bottom: 0},
    ...overrides,
  });
}

/** Replaces fields of the h1 handoff. */
export const setHandoff = (fields: Record<string, unknown>) => {
  mockState.handoffs.h1 = handoffFixture(fields);
};

/** A promise whose settlement the test controls. */
export function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<HandoffConfirmationScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<HandoffConfirmationScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) => {
  const [node] = root.findAll(n => n.type === 'Text' && textOf(n) === text);
  if (!node) {
    throw new Error(`no Text "${text}" in ${JSON.stringify(texts(root))}`);
  }
  return node;
};

export const icons = (root: ReactTestInstance) =>
  root
    .findAll(n => n.type === 'Icon')
    .map(n => ({name: n.props.name, color: n.props.color, size: n.props.size}));

export const styleOf = (node: ReactTestInstance) =>
  StyleSheet.flatten(node.props.style) ?? {};

/** The nearest host View that contains a node. */
export function viewOf(node: ReactTestInstance): ReactTestInstance {
  let current = node.parent;
  while (current && current.type !== 'View') {
    current = current.parent;
  }
  if (!current) {
    throw new Error('no View ancestor');
  }
  return current;
}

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

export const pressText = (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

export const alertSpy = () => jest.mocked(Alert.alert);

export function lastAlert() {
  const calls = alertSpy().mock.calls;
  const [title, message, buttons] = calls[calls.length - 1] ?? [];
  return {title, message, buttons: (buttons ?? []) as AlertButton[]};
}

/** Presses a button of the most recent Alert. */
export async function pressAlert(text: string) {
  const {buttons} = lastAlert();
  const button = buttons.find(b => b.text === text);
  if (!button) {
    throw new Error(`no alert button "${text}"`);
  }
  await act(async () => {
    await button.onPress?.();
    await flush();
  });
}

/**
 * Presses a button of the most recent Alert without waiting for its handler,
 * for a handler that awaits a promise the test settles later.
 */
export async function startAlert(text: string) {
  const {buttons} = lastAlert();
  const button = buttons.find(b => b.text === text);
  if (!button?.onPress) {
    throw new Error(`no alert button "${text}" with a handler`);
  }
  await act(async () => {
    button.onPress?.();
    await flush();
  });
}

/** Lets pending promises settle inside act. */
export async function settle() {
  await act(async () => {
    await flush();
  });
}

/** The upsell Modal element (rendered whether visible or not). */
export const upsellModal = (root: ReactTestInstance) =>
  root.find(n => n.props.animationType === 'slide' && n.props.transparent);

export function setUp() {
  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    await AsyncStorage.clear();
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
