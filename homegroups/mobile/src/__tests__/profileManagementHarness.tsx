/**
 * Shared harness for the ProfileManagementScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (plus react-native), which
 * guarantees the mocks are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert, Linking} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {flush} from './profileManagementQueries';

// The root navigator. Stable, like the real one: the screen's load effect
// lists it as a dependency.
export const mockRootNavigate = jest.fn();
const mockRootNavigation = {navigate: mockRootNavigate};
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockRootNavigation,
}));

export type MockState = {
  userData: Record<string, any> | null;
  authStatus: string;
  authError: string | null;
};
export const mockState = {} as MockState;
export const mockDispatch = jest.fn();

jest.mock('../store', () => ({
  useAppSelector: (selector: (s: object) => unknown) => selector({}),
  useAppDispatch: () => mockDispatch,
}));
jest.mock('../store/slices/authSlice', () => {
  const action = (type: string) =>
    jest.fn((payload?: unknown) => ({type, payload}));
  return {
    selectUserData: () => mockState.userData,
    selectAuthStatus: () => mockState.authStatus,
    selectAuthError: () => mockState.authError,
    fetchUserData: action('auth/fetchUserData'),
    updateDisplayName: action('auth/updateDisplayName'),
    updateSobrietyDate: action('auth/updateSobrietyDate'),
    updateUserPrivacySettings: action('auth/updateUserPrivacySettings'),
    updateUserNotificationSettings: action('auth/updateNotificationSettings'),
    updateUserPhoto: action('auth/updateUserPhoto'),
    updateUserPhoneNumber: action('auth/updateUserPhoneNumber'),
  };
});

type MockUser = {uid: string; email?: string | null; phoneNumber?: string};
export const mockSignOut = jest.fn();
export const mockAuth: {currentUser: MockUser | null; signOut: jest.Mock} = {
  currentUser: null,
  signOut: mockSignOut,
};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  ),
);

export const mockHttpsCallable = jest.fn();
export const mockCallable = jest.fn();
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({
      httpsCallable: (name: string) => {
        mockHttpsCallable(name);
        return mockCallable;
      },
    }),
  ),
);

export const mockStorageRef = jest.fn();
export const mockPutFile = jest.fn();
export const mockGetDownloadURL = jest.fn();
jest.mock('@react-native-firebase/storage', () =>
  require('../../__mocks__/firebase-modular/namespaced-services').storagePackage(
    () => ({
      ref: (path: string) => {
        mockStorageRef(path);
        return {putFile: mockPutFile, getDownloadURL: mockGetDownloadURL};
      },
    }),
  ),
);

export const mockLaunchImageLibrary = jest.fn();
jest.mock('react-native-image-picker', () => ({
  launchImageLibrary: (...args: unknown[]) => mockLaunchImageLibrary(...args),
}));

// The date picker renders nothing but records its latest props, so suites can
// drive select/close through its callbacks.
export const mockPickerProps: {current: Record<string, any> | null} = {
  current: null,
};
jest.mock('../components/common/DatePicker', () => ({
  __esModule: true,
  default: (props: Record<string, any>) => {
    mockPickerProps.current = props;
    return null;
  },
}));

import ProfileManagementScreen from '../screens/profile/ProfileManagementScreen';
export {
  fetchUserData,
  updateDisplayName,
  updateSobrietyDate,
  updateUserNotificationSettings,
  updateUserPhoneNumber,
  updateUserPhoto,
  updateUserPrivacySettings,
} from '../store/slices/authSlice';

export const ok = {unwrap: () => Promise.resolve()};
export const failWith = (reason: unknown) => ({
  unwrap: () => Promise.reject(reason),
});

/**
 * The fixture's recovery date: local noon on March 15, 2020, stored as an ISO
 * string like the user document stores it. Local noon reads "March 15, 2020"
 * in every zone from UTC-12 to UTC+14; no single UTC instant does.
 */
export const STORED_RECOVERY_DATE = new Date(2020, 2, 15, 12).toISOString();

/**
 * 18:00 local on June 1, 2024: 1,539 whole days after STORED_RECOVERY_DATE in
 * every zone. The six-hour margin absorbs a DST shift between the two dates.
 */
export const DISPLAY_NOW = new Date(2024, 5, 1, 18).toISOString();

export const fullUserData = () => ({
  id: 'user1',
  displayName: 'Sam Taylor',
  email: 'sam@test.com',
  photoURL: 'https://img.test/sam.jpg',
  phoneNumber: '5551234567',
  sobrietyStartDate: STORED_RECOVERY_DATE,
  showSobrietyDate: true,
  showPhoneNumber: false,
  privacySettings: {allowDirectMessages: false},
  notificationSettings: {
    meetings: false,
    announcements: true,
    celebrations: false,
    dailyReflections: false,
  },
});

export const mockGoBack = jest.fn();
const navigationProp = {goBack: mockGoBack} as any;

export function resetState(overrides: Partial<MockState> = {}) {
  mockPickerProps.current = null;
  mockAuth.currentUser = {uid: 'user1', email: 'Sam@Test.com'};
  Object.assign(mockState, {
    userData: {id: 'user1', displayName: 'Sam Taylor', email: 'sam@test.com'},
    authStatus: 'succeeded',
    authError: null,
    ...overrides,
  });
}

// A suite's first full-screen render runs ~1s locally but can pass Jest's 5s
// default on a loaded CI runner.
jest.setTimeout(20000);

const mounted: renderer.ReactTestRenderer[] = [];

export async function render(): Promise<ReactTestInstance> {
  let tree!: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(
      <ProfileManagementScreen navigation={navigationProp} />,
    );
    await flush();
  });
  mounted.push(tree);
  return tree.root;
}

/**
 * Replaces store state after mount and re-renders every mounted screen, as a
 * Redux store update would.
 */
export async function updateState(changes: Partial<MockState>) {
  Object.assign(mockState, changes);
  await act(async () => {
    mounted.forEach(tree =>
      tree.update(<ProfileManagementScreen navigation={navigationProp} />),
    );
    await flush();
  });
}

/** Fakes only Date, pinned to `iso`; promises and setImmediate stay real. */
export function fakeClock(iso: string) {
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
  jest.setSystemTime(new Date(iso));
}

export function unmountAll() {
  act(() => mounted.splice(0).forEach(tree => tree.unmount()));
}

export function setUp() {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDispatch.mockReturnValue(ok);
    mockCallable.mockResolvedValue({data: {}});
    mockSignOut.mockResolvedValue(undefined);
    mockPutFile.mockResolvedValue(undefined);
    mockGetDownloadURL.mockResolvedValue('https://img.test/new.jpg');
    mockLaunchImageLibrary.mockResolvedValue({didCancel: true});
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(Linking, 'canOpenURL').mockResolvedValue(true);
    jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    // The screen reports failures; the suites pin what the user sees.
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
export {logger} from '../utils/logger';
export * from './profileManagementQueries';
