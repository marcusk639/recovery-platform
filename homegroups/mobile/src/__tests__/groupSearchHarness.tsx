/**
 * Shared harness for the GroupSearchScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 *
 * The shared useGroupSearch hook is NOT mocked: it runs for real against the
 * mocked store, so the suites pin what the screen actually dispatches.
 */
import React from 'react';
import {Alert, PermissionsAndroid, Platform} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';

export const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate, goBack: jest.fn()}),
}));

export type Position =
  | {latitude: number; longitude: number}
  | {errorCode: number}
  | null;

export type MockState = {
  currentUser: {uid: string} | null;
  userData: {homeGroups?: string[]} | null;
  nearbyGroups: Record<string, unknown>[];
  groupsStatus: string;
  groupsError: string | null;
  /** What Geolocation.getCurrentPosition reports; null never calls back. */
  position: Position;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();
export const mockRequestPermission = jest.fn();
export const mockOpenSettings = jest.fn();
export const mockGetCurrentPosition = jest.fn();

jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => ({
      currentUser: mockState.currentUser,
    }),
  ),
);
jest.mock('@react-native-community/geolocation', () => ({
  __esModule: true,
  default: {
    getCurrentPosition: (...args: unknown[]) => mockGetCurrentPosition(...args),
  },
}));
jest.mock('react-native-permissions', () => ({
  PERMISSIONS: {
    IOS: {LOCATION_WHEN_IN_USE: 'ios.permission.LOCATION_WHEN_IN_USE'},
  },
  RESULTS: {
    GRANTED: 'granted',
    DENIED: 'denied',
    BLOCKED: 'blocked',
    UNAVAILABLE: 'unavailable',
  },
  request: (...args: unknown[]) => mockRequestPermission(...args),
  openSettings: (...args: unknown[]) => mockOpenSettings(...args),
}));
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  selectGroupsError: () => mockState.groupsError,
  selectNearbyGroups: () => mockState.nearbyGroups,
  selectSearchResults: () => [],
  selectGroupsStatus: () => mockState.groupsStatus,
  joinGroup: jest.fn((id: string) => ({type: 'groups/join', id})),
  searchGroups: jest.fn((arg: unknown) => ({type: 'groups/search', arg})),
  searchGroupsByLocation: jest.fn((arg: unknown) => ({
    type: 'groups/searchByLocation',
    arg,
  })),
  clearSearchResults: jest.fn(() => ({type: 'groups/clearSearchResults'})),
}));
jest.mock('../store/slices/authSlice', () => ({
  selectUserData: () => mockState.userData,
  fetchUserData: jest.fn((uid: string) => ({type: 'auth/fetchUserData', uid})),
}));
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

// Children render nothing but record their latest props, so suites can assert
// what the screen hands them and drive their callbacks.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/groups/search/LocationPickerModal',
  () => (props: Record<string, any>) => {
    mockChildProps.LocationPickerModal = props;
    return null;
  },
);
jest.mock(
  '../components/onboarding/AuthModal',
  () => (props: Record<string, any>) => {
    mockChildProps.AuthModal = props;
    return null;
  },
);

import GroupSearchScreen from '../screens/homegroup/GroupSearchScreen';

export const ok = {unwrap: () => Promise.resolve()};
export const HERE = {latitude: 40.1, longitude: -75.2};
export const PICKED = {
  address: 'Springfield Community Center, 1 Main St, Springfield',
  latitude: 39.8,
  longitude: -89.6,
};

export const group = (fields: Record<string, unknown> = {}) => ({
  id: 'g1',
  name: 'Sunrise Group',
  description: 'Morning meeting',
  location: 'Downtown',
  type: 'AA',
  memberCount: 12,
  ...fields,
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.assign(mockState, {
    currentUser: {uid: 'user1'},
    userData: {homeGroups: []},
    nearbyGroups: [],
    groupsStatus: 'succeeded',
    groupsError: null,
    position: HERE,
    ...overrides,
  });
}

// A first full-screen render can pass Jest's 5s default on a loaded runner.
jest.setTimeout(20000);

const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<GroupSearchScreen />);
    await flush();
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<GroupSearchScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

/** Runs the given platform for the rest of the test. */
export function onPlatform(os: 'ios' | 'android') {
  jest.replaceProperty(Platform, 'OS', os);
}

/** Every string under a node, nested Text included, in render order. */
export function fullText(node: ReactTestInstance): string {
  return node.children
    .map(child => (typeof child === 'string' ? child : fullText(child)))
    .join('');
}

const insideText = (node: ReactTestInstance) => {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === 'Text') {
      return true;
    }
  }
  return false;
};

/** The text of each outermost Text, so "Type: AA" reads as one string. */
export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text' && !insideText(n)).map(n => fullText(n));

export const textNode = (root: ReactTestInstance, text: string) => {
  const [node] = root.findAll(
    n => n.type === 'Text' && !insideText(n) && fullText(n) === text,
  );
  if (!node) {
    throw new Error(`no Text "${text}"`);
  }
  return node;
};

/** Host Icon names under a node, in render order. */
export const iconNames = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Icon').map(n => n.props.name);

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

export const pressText = async (root: ReactTestInstance, text: string) =>
  press(textNode(root, text));

/** Calls a recorded child prop (e.g. AuthModal's onAuthSuccess) inside act. */
export async function callChild(name: string, prop: string, ...args: any[]) {
  await act(async () => {
    await mockChildProps[name][prop](...args);
    await flush();
  });
}

export function dispatched() {
  return mockDispatch.mock.calls.map(c => c[0]);
}

export const locationSearches = () =>
  dispatched()
    .filter(a => a?.type === 'groups/searchByLocation')
    .map(a => a.arg);

export const alertSpy = () => Alert.alert as jest.Mock;
export const alertTitles = () => alertSpy().mock.calls.map(c => c[0]);

/** Presses a button of the nth Alert.alert call by its label. */
export async function pressAlertButton(callIndex: number, label: string) {
  const buttons = alertSpy().mock.calls[callIndex][2] as {
    text: string;
    onPress?: () => void;
  }[];
  const button = buttons.find(b => b.text === label);
  if (!button) {
    throw new Error(`no alert button "${label}"`);
  }
  await act(async () => {
    button.onPress?.();
    await flush();
  });
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    mockRequestPermission.mockResolvedValue('granted');
    mockGetCurrentPosition.mockImplementation(
      (success: (p: unknown) => void, failure: (e: unknown) => void) => {
        const position = mockState.position;
        if (position === null) {
          return;
        }
        if ('errorCode' in position) {
          failure({code: position.errorCode, message: 'geo failed'});
          return;
        }
        success({coords: {...position}});
      },
    );
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('granted');
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    resetState();
  });
  afterEach(() => {
    unmountAll();
    jest.restoreAllMocks();
  });
}

export {act};
