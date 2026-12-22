/**
 * Shared harness for the MeetingScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module, which guarantees the mocks
 * are registered before the screen is evaluated.
 */
import React from 'react';
import {Platform, StyleSheet} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import type {Location, Meeting} from '../types';

export const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate}),
}));

export const mockGetCurrentPosition = jest.fn();
jest.mock('@react-native-community/geolocation', () => ({
  __esModule: true,
  default: {
    getCurrentPosition: (...args: unknown[]) => mockGetCurrentPosition(...args),
  },
}));

export type MockState = {
  meetings: Partial<Meeting>[];
  /** Defaults to the ids of `meetings`, as the real slice keeps them. */
  filteredIds?: string[];
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
  reduxLocation: Location | null;
  favoritesCount: number;
  groups: Record<string, {id: string; name: string}>;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

const rootState = () => ({
  meetings: {
    filteredIds:
      mockState.filteredIds ?? mockState.meetings.map(m => m.id as string),
  },
});
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector(rootState()),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/meetingsSlice', () => ({
  setUserLocation: jest.fn(payload => ({
    type: 'meetings/setUserLocation',
    payload,
  })),
  fetchMeetings: jest.fn(payload => ({
    type: 'meetings/fetchMeetings',
    payload,
  })),
  filterMeetings: jest.fn(payload => ({
    type: 'meetings/filterMeetings',
    payload,
  })),
  toggleFavoriteMeeting: jest.fn(payload => ({
    type: 'meetings/toggleFavorite',
    payload,
  })),
  selectFilteredMeetings: () => mockState.meetings,
  selectMeetingsStatus: () => mockState.status,
  selectMeetingsError: () => mockState.error,
  selectUserLocation: () => mockState.reduxLocation,
  selectFavoriteMeetingsCount: () => mockState.favoritesCount,
}));
jest.mock('../store/slices/groupsSlice', () => ({
  fetchGroupById: jest.fn(payload => ({type: 'groups/fetchById', payload})),
  selectGroupById: (_state: unknown, id: string) => mockState.groups[id],
}));

// LocationPicker renders nothing but records its latest props, so suites can
// drive a place selection through its callback.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/groups/LocationPicker',
  () => (props: Record<string, any>) => {
    mockChildProps.LocationPicker = props;
    return null;
  },
);
jest.mock('../components/common/OfflineBanner', () => () => null);
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import MeetingsScreen from '../screens/meetings/MeetingScreen';

export const ok = {unwrap: () => Promise.resolve()};
export const DEVICE = {lat: 40, lng: -75};

/** A successful device fix at DEVICE. */
export const deviceFix = (success: (p: object) => void) =>
  success({coords: {latitude: DEVICE.lat, longitude: DEVICE.lng}});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.keys(mockState).forEach(k => delete (mockState as any)[k]);
  Object.assign(mockState, {
    meetings: [],
    status: 'succeeded',
    error: null,
    reduxLocation: null,
    favoritesCount: 0,
    groups: {},
    ...overrides,
  });
}

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

export const flush = () => new Promise(resolve => setImmediate(resolve));
const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<MeetingsScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

/** Changes what the mocked selectors return and re-renders the last screen. */
export function rerender(overrides: Partial<MockState>) {
  Object.assign(mockState, overrides);
  act(() => mounted[mounted.length - 1].update(<MeetingsScreen />));
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export const byTestID = (root: ReactTestInstance, id: string) =>
  root.findAll(n => n.props.testID === id);

export const has = (root: ReactTestInstance, id: string) =>
  byTestID(root, id).length > 0;

export const textOf = (node: ReactTestInstance) =>
  [node.props.children].flat(Infinity).join('');

export const texts = (root: ReactTestInstance) =>
  root.findAll(n => n.type === 'Text').map(textOf);

/** Presses the first node with this testID (the composite, not its host). */
export const press = (root: ReactTestInstance, id: string) =>
  act(() => byTestID(root, id)[0].props.onPress());

/** Presses the Touchable that wraps the Text showing exactly `label`. */
export function pressText(root: ReactTestInstance, label: string) {
  const text = root.find(n => n.type === 'Text' && textOf(n) === label);
  let node: ReactTestInstance | null = text;
  while (node && !node.props.onPress) {
    node = node.parent;
  }
  act(() => node!.props.onPress());
}

export const visible = (root: ReactTestInstance, id: string) =>
  byTestID(root, id)[0].props.visible;

/** The style given to the outermost node with this testID that takes one. */
export const flatStyle = (root: ReactTestInstance, id: string) =>
  StyleSheet.flatten(byTestID(root, id).find(n => n.props.style)!.props.style);

/** Payloads of every dispatched action of this type, in order. */
export const dispatched = (type: string) =>
  mockDispatch.mock.calls
    .map(c => c[0])
    .filter(a => a && a.type === type)
    .map(a => a.payload);

export const dispatchedTypes = () =>
  mockDispatch.mock.calls.map(c => c[0].type);

export const meeting = (
  overrides: Partial<Meeting> = {},
): Partial<Meeting> => ({
  id: 'm1',
  name: 'Sunrise Group',
  type: 'AA',
  day: 'monday',
  time: '19:00',
  address: '1 Main St',
  city: 'Springfield',
  state: 'IL',
  zip: '62701',
  ...overrides,
});

/**
 * Silences console output. The pre-split screen logged every failure with
 * console.error; the logger warns for expected ones, so `logged` accepts
 * either level. The level itself is pinned in failureLogging.test.ts.
 */
export function captureLogs() {
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const logged = (failure: unknown) =>
    [...error.mock.calls, ...warn.mock.calls].some(
      c => typeof c[0] === 'string' && c[1] === failure,
    );
  return {error, logged};
}

const originalOS = Platform.OS;
export function setOS(os: 'ios' | 'android') {
  (Platform as {OS: string}).OS = os;
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    mockGetCurrentPosition.mockImplementation(deviceFix);
    resetState();
  });
  afterEach(() => {
    unmountAll();
    setOS(originalOS as 'ios' | 'android');
    jest.restoreAllMocks();
  });
}

export {act};
