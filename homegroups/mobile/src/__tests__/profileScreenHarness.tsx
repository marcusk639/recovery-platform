/**
 * Shared harness for the ProfileScreen characterization suites.
 *
 * The jest.mock calls live here so the suites cannot drift apart on what is
 * stubbed. Test files import ONLY from this module (plus react-native), which
 * guarantees the mocks are registered before the screen is evaluated.
 */
import React from 'react';
import {Alert} from 'react-native';
import renderer, {act, ReactTestInstance} from 'react-test-renderer';
import {flush} from './profileScreenQueries';

export const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate}),
}));

export type MockState = {
  user: {uid: string; phoneNumber?: string | null} | null;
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
    selectUser: () => mockState.user,
    selectUserData: () => mockState.userData,
    selectAuthStatus: () => mockState.authStatus,
    selectAuthError: () => mockState.authError,
    signOut: action('auth/signOut'),
    fetchUserData: action('auth/fetchUserData'),
    updateUserPrivacySettings: action('auth/updateUserPrivacySettings'),
    updateSobrietyDate: action('auth/updateSobrietyDate'),
    updateDisplayName: action('auth/updateDisplayName'),
    updateUserPhoneNumber: action('auth/updateUserPhoneNumber'),
    updateUserPhoto: action('auth/updateUserPhoto'),
    updateUserNotificationSettings: action('auth/updateNotificationSettings'),
    updateSponsorSettings: action('auth/updateSponsorSettings'),
  };
});

// auth().currentUser drives the streak read and the photo storage path; the
// Redux user drives everything else. They are separate on purpose.
export const mockAuth: {currentUser: {uid: string} | null} = {
  currentUser: null,
};
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    () => mockAuth,
  ),
);

export const mockCollection = jest.fn();
export const mockDoc = jest.fn();
export const mockDocGet = jest.fn();
jest.mock('@react-native-firebase/firestore', () =>
  require('../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    () => ({
      collection: (name: string) => {
        mockCollection(name);
        return {
          doc: (id: string) => {
            mockDoc(id);
            return {get: () => mockDocGet()};
          },
        };
      },
    }),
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
// drive confirm/cancel through its callbacks.
export const mockChildProps: Record<string, Record<string, any>> = {};
jest.mock(
  'react-native-modal-datetime-picker',
  () => (props: Record<string, any>) => {
    mockChildProps.DatePicker = props;
    return null;
  },
);
jest.mock('@react-native-vector-icons/ionicons/static', () => 'Icon');

// The shipped values, mutable so suites can flip the gated rows on.
export const SHIPPED_FLAGS = {
  SHOW_V4_ANALYTICS_MY_RECOVERY_JOURNEY: false,
  SHOW_V4_CONTENT_DAILY_REFLECTION: true,
  SHOW_V4_CONTENT_LITERATURE: false,
  SHOW_V4_CONTENT_SOBRIETY_CALCULATOR: false,
};
export const mockFlags: Record<string, boolean> = {};
// A getter: the factory runs before this module's consts are initialised.
jest.mock('../config/featureFlags', () => ({
  get FEATURE_FLAGS() {
    return mockFlags;
  },
}));

import ProfileScreen from '../screens/profile/ProfileScreen';
export {
  fetchUserData,
  signOut,
  updateDisplayName,
  updateSobrietyDate,
  updateSponsorSettings,
  updateUserNotificationSettings,
  updateUserPhoneNumber,
  updateUserPhoto,
  updateUserPrivacySettings,
} from '../store/slices/authSlice';

export const ok = {unwrap: () => Promise.resolve()};
export const failWith = (reason: unknown) => ({
  unwrap: () => Promise.reject(reason),
});

/** A whole number of days before now, as the ISO string Redux stores. */
export const daysAgo = (days: number) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

export const fullUserData = () => ({
  id: 'user1',
  displayName: 'Sam T.',
  email: 'sam@test.com',
  photoURL: 'https://img.test/sam.jpg',
  phoneNumber: '5551234567',
  sobrietyStartDate: '2020-03-15T12:00:00.000Z',
  showSobrietyDate: true,
  showPhoneNumber: false,
  privacySettings: {allowDirectMessages: false},
  notificationSettings: {
    meetings: false,
    announcements: true,
    celebrations: false,
    dailyReflections: false,
  },
  sponsorSettings: {isAvailable: true, requirements: ['A'], bio: 'bio'},
});

export function resetState(overrides: Partial<MockState> = {}) {
  Object.keys(mockChildProps).forEach(k => delete mockChildProps[k]);
  Object.keys(mockFlags).forEach(k => delete mockFlags[k]);
  Object.assign(mockFlags, SHIPPED_FLAGS);
  mockAuth.currentUser = {uid: 'user1'};
  Object.assign(mockState, {
    user: {uid: 'user1'},
    userData: {id: 'user1', displayName: 'Sam T.', email: 'sam@test.com'},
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
    tree = renderer.create(<ProfileScreen />);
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
    mounted.forEach(tree => tree.update(<ProfileScreen />));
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
    mockDocGet.mockResolvedValue({data: () => undefined});
    mockCallable.mockResolvedValue({data: {}});
    mockPutFile.mockResolvedValue(undefined);
    mockGetDownloadURL.mockResolvedValue('https://img.test/new.jpg');
    mockLaunchImageLibrary.mockResolvedValue({didCancel: true});
    resetState();
    jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    unmountAll();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });
}

export {act};
export {logger} from '../utils/logger';
export * from './profileScreenQueries';
