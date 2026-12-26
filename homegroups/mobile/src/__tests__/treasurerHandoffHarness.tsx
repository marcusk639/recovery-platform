/**
 * Shared harness for the TreasurerHandoffScreen characterization suites.
 *
 * Firestore, auth and functions are the op-log mocks in
 * __mocks__/firebase-modular, so suites seed documents and assert the exact
 * reads and callable payloads. Two thin wrappers sit on top:
 * - onSnapshot keeps each listener's callbacks, so a suite can push a later
 *   snapshot (or an error) the way the group document would change on device;
 * - httpsCallable records the raw payload object and can hold a call open
 *   (holdCalls/releaseCalls) to observe the submitting state.
 *
 * Test files import ONLY from this module, so the mocks are registered before
 * the screen is evaluated. Every name and id is an obvious fake.
 */
import React from 'react';
import {Alert, AlertButton} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockGoBack = jest.fn();
export const mockNavigate = jest.fn();
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: mockGoBack}),
  useRoute: () => ({params: mockRouteParams, name: 'TreasurerHandoff'}),
}));

type Listener = {
  path: string;
  next: (snap: unknown) => void;
  error?: (e: unknown) => void;
};
export const mockListeners: Listener[] = [];
jest.mock('@react-native-firebase/firestore', () => {
  const actual = require('../../__mocks__/firebase-modular/firestore');
  return {
    ...actual,
    onSnapshot: (target: {path: string}, ...args: any[]) => {
      mockListeners.push({path: target.path, next: args[0], error: args[1]});
      return actual.onSnapshot(target, ...args);
    },
  };
});
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);

export const mockRawCalls: {name: string; data: Record<string, unknown>}[] =
  [];
export const mockCallGate: {promise: Promise<void> | null; open?: () => void} =
  {promise: null};
jest.mock('@react-native-firebase/functions', () => {
  const actual = require('../../__mocks__/firebase-modular/functions');
  return {
    ...actual,
    httpsCallable: (fns: unknown, name: string) => {
      const call = actual.httpsCallable(fns, name);
      return async (data: Record<string, unknown>) => {
        mockRawCalls.push({name, data});
        if (mockCallGate.promise) {
          await mockCallGate.promise;
        }
        return call(data);
      };
    },
  };
});

export const mockState: {group: Record<string, unknown> | undefined} = {
  group: undefined,
};
export const mockSelectorArgs: unknown[][] = [];
export const mockDispatch = jest.fn();
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupById: (...args: unknown[]) => {
    mockSelectorArgs.push(args);
    return mockState.group;
  },
  fetchGroupById: jest.fn((id: string) => ({type: 'groups/fetchById', id})),
}));
jest.mock('../utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import TreasurerHandoffScreen from '../screens/homegroup/TreasurerHandoffScreen';
import {setCurrentUser} from '../../__mocks__/firebase-modular/auth';
import {
  failNext,
  getOpLog,
  resetOpLog,
  seedDoc,
} from '../../__mocks__/firebase-modular/log';
export {fetchGroupById} from '../store/slices/groupsSlice';
export {logger} from '../utils/logger';
export {failNext, getOpLog, resetOpLog, seedDoc, setCurrentUser};
export {TreasurerHandoffScreen};

jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

/** A pending handoff as stored on groups/{id}.pendingTreasurerHandoff. */
export const handoff = (fields: Record<string, unknown> = {}) => ({
  fromUserId: 'fake-from',
  fromUserName: 'Fake Outgoing',
  toUserId: 'fake-to',
  toUserName: 'Fake Incoming',
  ...fields,
});

/** Seeds a member doc of g1 (and its users doc when `displayName` is set). */
export function seedMember(
  id: string,
  fields: Record<string, unknown>,
  displayName?: string,
) {
  seedDoc(`members/${id}`, {groupId: 'g1', ...fields});
  if (displayName !== undefined && fields.userId) {
    seedDoc(`users/${fields.userId}`, {displayName});
  }
}

/** user1 signed in, treasurer of g1, two other members, no pending handoff. */
export function resetState() {
  resetOpLog();
  mockListeners.splice(0);
  mockRawCalls.splice(0);
  mockSelectorArgs.splice(0);
  mockCallGate.promise = null;
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1', groupName: 'Fake Group'});
  mockState.group = {id: 'g1', name: 'Fake Group', treasurers: ['user1']};
  setCurrentUser({uid: 'user1'});
  seedDoc('groups/g1', {name: 'Fake Group'});
  seedMember('m1', {userId: 'user1', name: 'Fake Me'}, 'Fake Me');
  seedMember('m2', {userId: 'u2', name: 'Fake Alpha', role: 'GSR'}, 'Alpha');
  seedMember('m3', {userId: 'u3', name: 'Fake Beta'}, 'Beta');
}

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<TreasurerHandoffScreen />);
    await flush();
  });
  await act(async () => {
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

/** Delivers a new snapshot of groups/{id} to the screen's listener. */
export async function pushGroup(data: Record<string, unknown> | undefined) {
  const listener = mockListeners[mockListeners.length - 1];
  await act(async () => {
    listener.next({data: () => data});
    await flush();
  });
}

/** Holds every callable open until releaseCalls(). */
export function holdCalls() {
  mockCallGate.promise = new Promise<void>(resolve => {
    mockCallGate.open = resolve;
  });
}

export async function releaseCalls() {
  await act(async () => {
    mockCallGate.open?.();
    mockCallGate.promise = null;
    await flush();
  });
}

export const textOf = (node: ReactTestInstance): string =>
  node.children.map(c => (typeof c === 'string' ? c : textOf(c))).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

export const textNode = (root: ReactTestInstance, text: string) =>
  root.findAll(n => n.type === 'Text' && textOf(n) === text)[0];

export const icons = (root: ReactTestInstance) =>
  root.findAll(n => (n.type as unknown) === 'Icon').map(n => n.props);

export const spinners = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'ActivityIndicator').map(n => n.props);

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

/** Presses like a finger would: a disabled pressable is an error. */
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

export const pressText = (tree: renderer.ReactTestRenderer, label: string) =>
  press(textNode(tree.root, label));

export const searchInput = (root: ReactTestInstance) =>
  root.findByProps({placeholder: 'Search members...'});

export const messageInput = (root: ReactTestInstance) =>
  root.findByProps({placeholder: 'Add a message (optional)'});

export async function type(input: ReactTestInstance, value: string) {
  await act(async () => {
    input.props.onChangeText(value);
    await flush();
  });
}

export const alertCalls = () =>
  (Alert.alert as jest.Mock).mock.calls as [
    string,
    string?,
    AlertButton[]?,
  ][];

export const lastAlert = () => {
  const calls = alertCalls();
  return calls[calls.length - 1];
};

/** Presses the button named `label` on the most recent Alert. */
export async function confirm(label: string) {
  const buttons = lastAlert()[2] ?? [];
  const button = buttons.find(b => b.text === label);
  if (!button) {
    throw new Error(`no alert button ${label}`);
  }
  // Not awaited: a held callable (holdCalls) would otherwise never return.
  await act(async () => {
    button.onPress?.();
    await flush();
  });
}

/** Callable entries of the op log. */
export const calls = () => getOpLog().filter(e => e.op === 'call');

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
    setCurrentUser(null);
  });
}

export {act};
