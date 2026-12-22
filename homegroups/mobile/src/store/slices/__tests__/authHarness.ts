/**
 * Shared harness for the authSlice characterization suites.
 *
 * The jest.mock calls live here so every auth spec stubs the same boundary:
 * the models (UserModel, MemberModel, GroupModel), Firebase Auth, AsyncStorage
 * (the package's in-memory jest mock) and the logger. Spec files import ONLY
 * from this module, which guarantees the mocks are registered before the
 * slice under test is evaluated.
 */
import {configureStore} from '@reduxjs/toolkit';
import AsyncStorage from '@react-native-async-storage/async-storage';
import auth from '@react-native-firebase/auth';
import authReducer, {setUser} from '../authSlice';
import {UserModel} from '../../../models/UserModel';
import {MemberModel} from '../../../models/MemberModel';
import {GroupModel} from '../../../models/GroupModel';
import {logger} from '../../../utils/logger';
import type {AuthState} from '../authSlice';

jest.mock('../../../models/UserModel', () => ({
  UserModel: {
    getById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updatePhotoURL: jest.fn(),
    getOnboardingStatus: jest.fn(),
    setOnboardingComplete: jest.fn(),
    addFcmToken: jest.fn(),
  },
}));

jest.mock('../../../models/MemberModel', () => ({
  MemberModel: {updateUserAcrossMemberships: jest.fn()},
}));

jest.mock('../../../models/GroupModel', () => ({
  GroupModel: {addMember: jest.fn(), requestAdminAccess: jest.fn()},
}));

jest.mock('../../../utils/logger', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

jest.mock('@react-native-firebase/auth', () => {
  const instance = {
    onAuthStateChanged: jest.fn(),
    signInWithEmailAndPassword: jest.fn(),
    createUserWithEmailAndPassword: jest.fn(),
    signOut: jest.fn(),
  };
  const fn: any = () => instance;
  // The slice is on the modular API (RN 0.88 upgrade); these reach the same
  // instance jest.fns the specs stub and assert on.
  return {
    __esModule: true,
    default: fn,
    getAuth: () => instance,
    onAuthStateChanged: (a: any, cb: any) => a.onAuthStateChanged(cb),
    signInWithEmailAndPassword: (a: any, email: string, password: string) =>
      a.signInWithEmailAndPassword(email, password),
    createUserWithEmailAndPassword: (a: any, email: string, password: string) =>
      a.createUserWithEmailAndPassword(email, password),
    signOut: (a: any) => a.signOut(),
  };
});

export * from '../authSlice';
export {authReducer};

export const userModel = UserModel as unknown as Record<
  | 'getById'
  | 'create'
  | 'update'
  | 'updatePhotoURL'
  | 'getOnboardingStatus'
  | 'setOnboardingComplete'
  | 'addFcmToken',
  jest.Mock
>;
export const memberModel = MemberModel as unknown as {
  updateUserAcrossMemberships: jest.Mock;
};
export const groupModel = GroupModel as unknown as {
  addMember: jest.Mock;
  requestAdminAccess: jest.Mock;
};
export const log = logger as unknown as Record<
  'debug' | 'info' | 'warn' | 'error',
  jest.Mock
>;
export const firebaseAuth = (
  auth as unknown as () => Record<
    | 'onAuthStateChanged'
    | 'signInWithEmailAndPassword'
    | 'createUserWithEmailAndPassword'
    | 'signOut',
    jest.Mock
  >
)();
export const storage = AsyncStorage as unknown as Record<
  'getItem' | 'setItem' | 'multiRemove' | 'clear',
  jest.Mock
>;

export const UID = 'user-1';

/** A Firebase Auth user as the slice sees it; updateProfile is spied. */
export function firebaseUser(uid = UID) {
  return {uid, updateProfile: jest.fn(() => Promise.resolve())} as any;
}

/** A model User as UserModel returns it. */
export function modelUser(overrides: Record<string, unknown> = {}) {
  return {
    uid: UID,
    email: 'member@example.test',
    displayName: 'Member',
    homeGroups: ['g1'],
    role: 'user',
    notificationSettings: {meetings: false},
    privacySettings: {allowDirectMessages: false},
    ...overrides,
  } as any;
}

export function makeStore(overrides?: Partial<AuthState>) {
  const base = authReducer(undefined, {type: '@@INIT'});
  return configureStore({
    reducer: {auth: authReducer},
    preloadedState: {auth: {...base, ...overrides}} as any,
    // Matches src/store/index.ts: Firebase user objects live in state.
    middleware: gdm => gdm({serializableCheck: false}),
  });
}

export type TestStore = ReturnType<typeof makeStore>;

/** Store with a signed-in Firebase user and, optionally, their loaded entity. */
export function signedInStore(opts: {withEntity?: boolean} = {}) {
  const user = firebaseUser();
  const store = makeStore();
  store.dispatch(setUser(user));
  if (opts.withEntity) {
    store.dispatch({
      type: 'auth/fetchUserData/fulfilled',
      payload: {
        id: UID,
        uid: UID,
        email: null,
        displayName: 'Old',
        photoURL: null,
        phoneNumber: null,
        sobrietyStartDate: null,
        subscriptionTier: 'free',
        subscriptionValidUntil: null,
        fcmTokens: ['existing'],
      },
    });
  }
  return {store, user};
}

export const authState = (store: TestStore) =>
  store.getState().auth as AuthState;

export const entity = (store: TestStore, id = UID) =>
  authState(store).users.entities[id] as any;

export function resetHarness() {
  jest.clearAllMocks();
  return AsyncStorage.clear();
}
