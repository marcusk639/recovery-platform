/**
 * Shared harness for the EditMeetingInstanceScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Specs import ONLY from this module, which guarantees the mocks are
 * registered before the screen is evaluated.
 *
 * Firestore, Functions and Auth use the operation-log mocks, so suites assert
 * the exact paths and payloads. Every local-time read and write is pinned to
 * a zone (America/Chicago unless a spec picks another), so results do not
 * depend on the machine's TZ.
 */
import React from 'react';
import {Alert, Platform} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {installZoneShims, setNow, useZone} from './editMeetingInstanceZone';
import {flush} from './editMeetingInstanceQueries';

jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/functions'),
);

export const mockNavigation = {
  navigate: jest.fn(),
  goBack: jest.fn(),
  setOptions: jest.fn(),
};
export const mockRouteParams: Record<string, unknown> = {};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: mockRouteParams}),
}));

/** Store entities by id; the screen selects by the route's instanceId. */
export const mockInstances: Record<string, Record<string, any> | undefined> =
  {};
export const mockDispatch = jest.fn();
export const mockUnwrap = jest.fn();
jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/meetingsSlice', () => ({
  selectMeetingInstanceById: (_state: object, id: string) => mockInstances[id],
  updateMeetingInstance: jest.fn((arg: unknown) => ({
    type: 'meetings/updateInstance',
    arg,
  })),
  fetchUpcomingMeetingInstances: jest.fn((groupId: string) => ({
    type: 'meetings/fetchUpcomingInstances',
    groupId,
  })),
}));
jest.mock('@react-native-community/datetimepicker', () => 'DateTimePicker');
jest.mock(
  '@react-native-vector-icons/material-design-icons/static',
  () => 'Icon',
);

import EditMeetingInstanceScreen from '../screens/homegroup/EditMeetingInstanceScreen';
import {setCurrentUser} from '../../__mocks__/firebase-modular/auth';
import {resetOpLog} from '../../__mocks__/firebase-modular/log';
import {logger} from '../utils/logger';
export {
  updateMeetingInstance,
  fetchUpcomingMeetingInstances,
} from '../store/slices/meetingsSlice';
export {
  getOpLog,
  resetOpLog,
  seedCall,
  seedDoc,
  failNext,
} from '../../__mocks__/firebase-modular/log';
export {setCurrentUser, logger};

/** 1:00 PM in Chicago (CST), Jan 20 2027. */
export const SCHEDULED = '2027-01-20T19:00:00.000Z';
/** Ten days before SCHEDULED: far outside the check-in window. */
export const DEFAULT_NOW = '2027-01-10T15:00:00.000Z';

/** An instance with every editable field set to an obviously fake value. */
export const makeInstance = (fields: Record<string, unknown> = {}) => ({
  id: 'i1',
  instanceId: 'i1',
  meetingId: 'mt1',
  groupId: 'g1',
  name: 'Test Meeting',
  format: 'discussion',
  scheduledAt: new Date(SCHEDULED),
  location: 'loc-fake',
  address: '1 Example Way',
  city: 'Sampleton',
  state: 'ZZ',
  zip: '00000',
  locationName: 'Test Hall',
  isOnline: false,
  link: 'https://example.invalid/m',
  onlineNotes: 'online-notes-fake',
  isCancelled: false,
  instanceNotice: 'notice-fake',
  isPublic: false,
  attendeeCount: 0,
  ...fields,
});

/** Puts `inst` in the store under id i1 (undefined: not loaded yet). */
export function setInstance(inst: Record<string, unknown> | undefined) {
  Object.keys(mockInstances).forEach(k => delete mockInstances[k]);
  if (inst) {
    mockInstances.i1 = inst;
  }
}

export function resetState() {
  Object.keys(mockRouteParams).forEach(k => delete mockRouteParams[k]);
  Object.assign(mockRouteParams, {
    groupId: 'g1',
    groupName: 'Test Group',
    instanceId: 'i1',
  });
  setInstance(makeInstance());
  setCurrentUser({uid: 'u1'});
}

export const setOS = (os: 'ios' | 'android') =>
  jest.replaceProperty(Platform, 'OS', os);

// A suite's first full-screen render can pass Jest's 5s default on a loaded
// CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<renderer.ReactTestRenderer> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<EditMeetingInstanceScreen />);
    await flush();
  });
  mounted.push(tree);
  return tree;
}

export async function rerender(tree: renderer.ReactTestRenderer) {
  await act(async () => {
    tree.update(<EditMeetingInstanceScreen />);
    await flush();
  });
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

/** The `updates` object of the nth updateMeetingInstance dispatch. */
export const savedUpdates = (n = 0) => {
  const {updateMeetingInstance: update} = jest.requireMock(
    '../store/slices/meetingsSlice',
  );
  return (update as jest.Mock).mock.calls[n][0];
};

export const dispatchedTypes = () =>
  mockDispatch.mock.calls.map(c => c[0]?.type);

/** A promise the test settles by hand, to observe in-flight states. */
export function deferred<T = unknown>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {promise, resolve, reject};
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    resetOpLog();
    installZoneShims();
    useZone('America/Chicago');
    setNow(DEFAULT_NOW);
    mockUnwrap.mockImplementation(() => Promise.resolve());
    mockDispatch.mockImplementation(() => ({unwrap: mockUnwrap}));
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(logger, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    setCurrentUser(null);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
export * from './editMeetingInstanceQueries';
export {localDate, setNow, useZone} from './editMeetingInstanceZone';
