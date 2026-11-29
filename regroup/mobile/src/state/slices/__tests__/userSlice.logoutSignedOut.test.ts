/**
 * Logout when Firebase is already signed out: account deletion signs out
 * (services/account.ts) and then dispatches logout. RNFirebase rejects
 * signOut with no-current-user when nobody is signed in, which used to stop
 * the thunk before it cleared the cache, signed in anonymously and reset to
 * the landing screen, leaving the deleted account's state in Redux. This runs
 * the real thunk over the real users.signOut.
 */
// users.tsx's own imports aren't needed for signOut; keep their chain out.
jest.mock('../../../services/house', () => ({}));
jest.mock('../../../services/users', () => ({
  signOut: jest.requireActual('../../../services/users').signOut,
  anonymouslyLogin: jest.fn(() => Promise.resolve({ user: { uid: 'anon' } })),
  getUser: jest.fn(() => Promise.resolve({ id: 'anon', isAnonymous: true })),
  createAnonUser: jest.fn(),
  userCollection: {},
}));
jest.mock('../../../util/user', () => ({
  getFirebaseUserFromUserCredential: (c: { user: { uid: string } }) => c.user,
}));
jest.mock('../../../util/subscription', () => ({ subscriptionStatus: jest.fn() }));
const mockClear = jest.fn();
jest.mock('../../queryClient', () => ({ queryClient: { clear: () => mockClear() } }));
const mockNavDispatch = jest.fn();
jest.mock('../../../navigation/service', () => ({
  __esModule: true,
  default: {},
  navigationRef: { current: { dispatch: (a: unknown) => mockNavDispatch(a) } },
  improvedNavigationService: {},
}));
jest.mock('@react-navigation/native', () => ({
  CommonActions: { reset: jest.fn((payload) => ({ type: 'RESET', payload })) },
}));

import { configureStore } from '@reduxjs/toolkit';
import { getAuth } from '@react-native-firebase/auth';
import userReducer, { logout } from '../userSlice';
import { Routes } from '../../../navigation/types';

const mockAuth = getAuth() as unknown as { currentUser: unknown; signOut: jest.Mock };

describe('logout with nobody signed in (after an account deletion)', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockAuth.currentUser = null;
    // What RNFirebase's native signOut does with no current user.
    mockAuth.signOut.mockRejectedValue(
      Object.assign(new Error('No user currently signed in.'), { code: 'auth/no-current-user' }),
    );
  });
  afterEach(() => {
    jest.useRealTimers();
    mockAuth.signOut.mockReset();
    mockAuth.signOut.mockResolvedValue(undefined);
  });

  it('still clears the cache, signs in anonymously and resets to the landing screen', async () => {
    const store = configureStore({ reducer: { user: userReducer } });
    const action = await store.dispatch(logout() as any);
    jest.runAllTimers();

    expect(action.type).toBe('user/logout/fulfilled');
    expect(mockAuth.signOut).not.toHaveBeenCalled();
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(store.getState().user.anonymous).toBe(true);
    expect(mockNavDispatch).toHaveBeenCalledWith({
      type: 'RESET',
      payload: {
        index: 0,
        routes: [
          {
            name: Routes.PriorAuth,
            state: { index: 0, routes: [{ name: Routes.InitialLanding }] },
          },
        ],
      },
    });
  });
});
