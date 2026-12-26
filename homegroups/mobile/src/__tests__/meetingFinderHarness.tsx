/**
 * Shared harness for the MeetingFinderScreen characterization suites (the
 * Meetings tab).
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (or require it, when they
 * must patch globals first), which guarantees the mocks are registered before
 * the screen is evaluated.
 */
import React from 'react';
import {Linking, PermissionsAndroid, Platform, StyleSheet} from 'react-native';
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

// The map renders as host nodes named MapView and Marker, so suites can read
// the region and markers it was given.
jest.mock('react-native-maps', () => {
  const R = require('react');
  const MapView = R.forwardRef((props: object, _ref: unknown) =>
    R.createElement('MapView', props),
  );
  const Marker = (props: object) => R.createElement('Marker', props);
  return {__esModule: true, default: MapView, Marker};
});

export type MockState = {
  meetings: Partial<Meeting>[];
  /** Defaults to the ids of `meetings`, as the real slice keeps them. */
  filteredIds?: string[];
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
  reduxLocation: Location | null;
  favoritesCount: number;
  favoriteIds: string[];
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
  selectFavoriteIds: () => mockState.favoriteIds,
}));

// The place-search modal renders nothing but records its latest props, so
// suites can drive a place selection through its callback.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  '../components/groups/search/LocationPickerModal',
  () => (props: Record<string, any>) => {
    mockChildProps.LocationPickerModal = props;
    return null;
  },
);
jest.mock('../components/common/OfflineBanner', () => () => null);
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import MeetingFinderScreen from '../screens/meetings/MeetingFinderScreen';

export const DEVICE = {lat: 40, lng: -75};
export const AUSTIN = {
  address: 'Austin, TX, USA',
  latitude: 30.27,
  longitude: -97.74,
};

/** A successful device fix at DEVICE. */
export const deviceFix = (success: (p: object) => void) =>
  success({coords: {latitude: DEVICE.lat, longitude: DEVICE.lng}});
/** A failed device fix. */
export const noFix = (_ok: unknown, fail: (e: object) => void) =>
  fail({code: 2});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.keys(mockState).forEach(k => delete (mockState as any)[k]);
  Object.assign(mockState, {
    meetings: [],
    status: 'succeeded',
    error: null,
    reduxLocation: null,
    favoritesCount: 0,
    favoriteIds: [],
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
    tree = renderer.create(<MeetingFinderScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

/** Changes what the mocked selectors return and re-renders the last screen. */
export function rerender(overrides: Partial<MockState>) {
  Object.assign(mockState, overrides);
  act(() => mounted[mounted.length - 1].update(<MeetingFinderScreen />));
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

/** Icon host nodes (name, color, size) under a node. */
export const icons = (node: ReactTestInstance) =>
  node.findAll(n => n.type === 'Icon').map(n => n.props);

/** Presses the first node with this testID (the composite, not its host). */
export const press = async (root: ReactTestInstance, id: string) =>
  act(async () => {
    byTestID(root, id)[0].props.onPress();
    await flush();
  });

/** The style given to the outermost node with this testID that takes one. */
export const flatStyle = (root: ReactTestInstance, id: string) =>
  StyleSheet.flatten(byTestID(root, id).find(n => n.props.style)!.props.style);

/** Types into the "Filter by name or address" box. */
export const typeFilter = (root: ReactTestInstance, text: string) =>
  act(() => byTestID(root, 'meeting-finder-search')[0].props.onChangeText(text));

/** The latest props the place-search modal was rendered with. */
export const modal = () => mockChildProps.LocationPickerModal;

/** Picks a place in the place-search modal. */
export const pickPlace = async (place: typeof AUSTIN = AUSTIN) =>
  act(async () => {
    modal().onLocationSelect(place);
    await flush();
  });

/** Payloads of every dispatched action of this type, in order. */
export const dispatched = (type: string) =>
  mockDispatch.mock.calls
    .map(c => c[0])
    .filter(a => a && a.type === type)
    .map(a => a.payload);

export const fetches = () => dispatched('meetings/fetchMeetings');
export const filters = () => dispatched('meetings/filterMeetings');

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
  groupId: 'g1',
  ...overrides,
});

const originalOS = Platform.OS;
export function setOS(os: 'ios' | 'android') {
  (Platform as {OS: string}).OS = os;
}

export const mockPermissionRequest = () =>
  jest.spyOn(PermissionsAndroid, 'request');
export const mockOpenURL = () =>
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockImplementation(action => action);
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
