/**
 * M8: the logout thunk releases this device's push token
 * (services/pushTokenRelease.ts) before it signs out, while the user's own
 * credentials can still write their users doc, and a failed release never
 * stops the logout. The release itself is covered in
 * services/__tests__/pushTokenRelease.oplog.test.ts.
 */
jest.mock('../../../../firebase-setup', () => ({ firestore: {}, functions: {} }));
const mockOrder: string[] = [];
jest.mock('../../../services/pushTokenRelease', () => ({
  releaseDevicePushToken: jest.fn(async () => {
    mockOrder.push('release');
  }),
}));
jest.mock('../../../services/users', () => ({
  signOut: jest.fn(async () => {
    mockOrder.push('signOut');
  }),
  anonymouslyLogin: jest.fn(() => Promise.resolve({ user: { uid: 'anon' } })),
  getUser: jest.fn(() => Promise.resolve({ id: 'anon', isAnonymous: true, messagingToken: [] })),
  createAnonUser: jest.fn(),
  userCollection: {},
}));
jest.mock('../../../util/user', () => ({
  getFirebaseUserFromUserCredential: (c: { user: { uid: string } }) => c.user,
}));
jest.mock('../../../util/subscription', () => ({ subscriptionStatus: jest.fn() }));
jest.mock('../../queryClient', () => ({ queryClient: { clear: jest.fn() } }));
jest.mock('../../../navigation/service', () => ({
  __esModule: true,
  default: {},
  navigationRef: { current: { dispatch: jest.fn() } },
  improvedNavigationService: {},
}));
jest.mock('@react-navigation/native', () => ({
  CommonActions: { reset: jest.fn((payload) => ({ type: 'RESET', payload })) },
}));

import { configureStore } from '@reduxjs/toolkit';
import userReducer, { logout } from '../userSlice';
import { addMessagingToken } from '../userMessagingToken';
import { releaseDevicePushToken } from '../../../services/pushTokenRelease';

const release = releaseDevicePushToken as jest.Mock;

function signedInStore() {
  const initial = userReducer(undefined, { type: '@@init' });
  const store = configureStore({
    reducer: { user: userReducer },
    preloadedState: { user: { ...initial, user: { id: 'u1', messagingToken: [] } } },
  });
  store.dispatch({ type: addMessagingToken.fulfilled.type, payload: 'tok-a' });
  expect(store.getState().user.user?.messagingToken).toEqual(['tok-a']);
  return store;
}

describe('logout releases the push token', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockOrder.length = 0;
    release.mockClear();
  });
  afterEach(() => jest.useRealTimers());

  it('releases the token before signing out', async () => {
    const store = configureStore({ reducer: { user: userReducer } });
    const action = await store.dispatch(logout() as any);

    expect(action.type).toBe('user/logout/fulfilled');
    expect(mockOrder).toEqual(['release', 'signOut']);
  });

  it('still logs out if the release throws', async () => {
    release.mockRejectedValueOnce(new Error('unexpected'));
    const store = configureStore({ reducer: { user: userReducer } });
    const action = await store.dispatch(logout() as any);

    expect(action.type).toBe('user/logout/fulfilled');
    expect(store.getState().user.anonymous).toBe(true);
  });

  it("leaves none of the signed-out user's tokens in state", async () => {
    const store = signedInStore();
    await store.dispatch(logout() as any);

    expect(store.getState().user.user?.messagingToken).toEqual([]);
  });
});
