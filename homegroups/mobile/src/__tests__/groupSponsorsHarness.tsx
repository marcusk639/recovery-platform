/**
 * Shared harness for the GroupSponsorsScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * Sponsors carry names, bios and sobriety dates: every fixture is an
 * obviously fake person ("Test Sponsor A") and nothing is printed.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {flush, restoreZone, textOf} from './groupSponsorsQueries';

export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({params: mockRouteParams}),
}));

export type MockState = {
  currentUser: {uid: string} | null;
  members: Record<string, unknown>[];
  sponsorships: Record<string, unknown>[];
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();
/** What useAppSelector hands each selector. */
export const mockStoreState = {tag: 'store-state'};

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      get currentUser() {
        return mockState.currentUser;
      },
    }),
  ),
);

/** The callable function returned for every name. */
export const mockCallable = jest.fn();
export const mockHttpsCallable = jest.fn((_name: string) => mockCallable);
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => mockHttpsCallable(name),
    }),
  ),
);

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) =>
    selector(mockStoreState),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/membersSlice', () => ({
  selectMembersByGroupId: jest.fn(
    (_state: unknown, _groupId: string) => mockState.members,
  ),
}));
jest.mock('../store/slices/sponsorshipSlice', () => ({
  selectAllSponsorships: () => mockState.sponsorships,
  requestSponsorship: jest.fn((arg: unknown) => ({
    type: 'sponsorship/request',
    arg,
  })),
}));
// Host stand-ins: the tree keeps their props, so suites can read them.
jest.mock('../components/UserImage', () => 'UserImage');
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import GroupSponsorsScreen from '../screens/homegroup/GroupSponsorsScreen';
export {selectMembersByGroupId} from '../store/slices/membersSlice';
export {requestSponsorship} from '../store/slices/sponsorshipSlice';
export * from './groupSponsorsQueries';

export const ME = 'u-me';
export const ok = {unwrap: () => Promise.resolve({})};
export const rejectWith = (error: unknown) => ({
  unwrap: () => Promise.reject(error),
});

/** A promise the suite settles by hand, to hold a request in flight. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {groupId: 'g1'});
  Object.assign(mockState, {
    currentUser: {uid: ME},
    members: [],
    sponsorships: [],
    ...overrides,
  });
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupSponsorsScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupSponsorsScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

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

/** Calls the handler even when the control is disabled (defense checks). */
export async function forcePress(node: ReactTestInstance) {
  await act(async () => {
    await pressableOf(node).props.onPress();
    await flush();
  });
}

export function textNodes(root: ReactTestInstance, text: string) {
  return root.findAll(n => n.type === 'Text' && textOf(n) === text);
}

export async function pressText(root: ReactTestInstance, text: string) {
  const [node] = textNodes(root, text);
  if (!node) {
    throw new Error(`no text "${text}"`);
  }
  await press(node);
}

/** Types into the request message box. */
export async function typeMessage(root: ReactTestInstance, value: string) {
  const [input] = root.findAll(
    n => n.type === 'TextInput' && n.props.onChangeText,
  );
  await act(async () => {
    input.props.onChangeText(value);
    await flush();
  });
}

export function alertCalls() {
  return (Alert.alert as jest.Mock).mock.calls.map(c => [c[0], c[1]]);
}

export function dispatchedArgs() {
  return mockDispatch.mock.calls.map(c => c[0]);
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    mockCallable.mockResolvedValue({data: {sponsors: []}});
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
    restoreZone();
  });
}

export {act};
