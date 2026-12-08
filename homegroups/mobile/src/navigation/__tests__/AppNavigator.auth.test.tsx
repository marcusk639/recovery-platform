/**
 * AppNavigator's Firebase Auth use, on the dual-shape auth mock
 * (__mocks__/firebase-modular/auth.js): the one auth-state listener (signed-in
 * and signed-out branches) and its unsubscribe, and the foreground token
 * refresh that runs only for a signed-in user.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. Child navigators and screens are stubbed.
 */
jest.mock('@react-native-firebase/auth', () =>
  require('../../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-navigation/stack', () => ({
  createStackNavigator: () => ({
    Navigator: ({children}: {children: React.ReactNode}) => children,
    Screen: () => null,
  }),
}));
jest.mock('../../screens/SplashScreen', () => () => null);
jest.mock('../AuthNavigator', () => () => null);
jest.mock('../MainTabNavigator', () => () => null);
jest.mock('../IntergroupNavigator', () => () => null);
jest.mock('../../screens/onboarding', () => ({OnboardingScreen: () => null}));
jest.mock('../../services/activityTracker', () => ({trackLogin: jest.fn()}));
jest.mock('../../services/firebase/auth', () => ({
  refreshAuthToken: jest.fn(() => Promise.resolve('t')),
}));
const mockDispatch = jest.fn((action: unknown) => ({
  action,
  unwrap: () => Promise.resolve(),
}));
jest.mock('../../store', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (s: unknown) => unknown) =>
    selector({
      auth: {
        isAuthenticated: false,
        onboardingComplete: null,
        onboardingData: null,
      },
    }),
}));

import path from 'path';
import React from 'react';
import {AppState} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {trackLogin} from '../../services/activityTracker';
import {refreshAuthToken} from '../../services/firebase/auth';

const {
  instance,
  setCurrentUser,
} = require('../../../__mocks__/firebase-modular/auth');

// jest.config.js maps any `../App…` import (this one included) to the App stub,
// so the real navigator is required by absolute path.
const AppNavigator = require(path.resolve(
  __dirname,
  '../AppNavigator',
)).default;
const originalListen = instance.onAuthStateChanged;
let appStateHandler: (s: string) => Promise<void>;
const mounted: renderer.ReactTestRenderer[] = [];

async function mount() {
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<AppNavigator />);
  });
  mounted.push(tree!);
  return tree!;
}

const dispatchedTypes = () =>
  mockDispatch.mock.calls.map(([a]: any[]) =>
    typeof a === 'function' ? 'thunk' : a.type,
  );

beforeEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
  setCurrentUser(null);
  Object.defineProperty(AppState, 'currentState', {
    value: 'active',
    configurable: true,
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((
    _t: string,
    cb: any,
  ) => {
    appStateHandler = cb;
    return {remove: jest.fn()};
  }) as any);
  ['log', 'warn', 'error'].forEach(k =>
    jest.spyOn(console, k as any).mockImplementation(() => {}),
  );
});

afterEach(() => {
  mounted.splice(0).forEach(tree => act(() => tree.unmount()));
});

it('a signed-out user: one listener, setUser(null), anonymous onboarding read, unsubscribed on unmount', async () => {
  const stop = jest.fn();
  const listen = jest
    .spyOn(instance, 'onAuthStateChanged')
    .mockImplementation((cb: any) => {
      stop.mockImplementation(originalListen(cb));
      return stop;
    });
  (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('true');

  await mount();

  expect(listen).toHaveBeenCalledTimes(1);
  expect(mockDispatch.mock.calls[0][0]).toEqual({
    type: 'auth/setUser',
    payload: null,
  });
  expect(AsyncStorage.getItem).toHaveBeenCalledWith(
    '@onboarding_complete_anonymous',
  );
  expect(mockDispatch.mock.calls[1][0]).toEqual({
    type: 'auth/setOnboardingComplete',
    payload: true,
  });
  expect(trackLogin).not.toHaveBeenCalled();

  act(() => mounted.pop()!.unmount());
  expect(stop).toHaveBeenCalledTimes(1);
});

it('a signed-in user: setUser(user), the onboarding check, then trackLogin', async () => {
  const user = {uid: 'u1'};
  setCurrentUser(user);

  await mount();

  expect(mockDispatch.mock.calls[0][0]).toEqual({
    type: 'auth/setUser',
    payload: user,
  });
  expect(dispatchedTypes()).toEqual(['auth/setUser', 'thunk']);
  expect(trackLogin).toHaveBeenCalledTimes(1);
  expect(AsyncStorage.getItem).not.toHaveBeenCalledWith(
    '@onboarding_complete_anonymous',
  );
});

it('refreshes the token on return to the foreground only when signed in', async () => {
  await mount();

  await act(async () => {
    await appStateHandler('background');
    await appStateHandler('active');
  });
  expect(refreshAuthToken).not.toHaveBeenCalled();

  setCurrentUser({uid: 'u1'});
  await act(async () => {
    await appStateHandler('background');
    await appStateHandler('active');
  });
  // trackLogin's sign-in stamped lastTokenRefresh just now, so the 5-minute
  // throttle holds the refresh back.
  expect(refreshAuthToken).not.toHaveBeenCalled();
});

it('refreshes on foreground for a signed-in user once the throttle has passed', async () => {
  const now = jest.spyOn(Date, 'now');
  now.mockReturnValue(1_000_000);
  setCurrentUser({uid: 'u1'});
  await mount();

  now.mockReturnValue(1_000_000 + 5 * 60 * 1000 + 1);
  await act(async () => {
    await appStateHandler('background');
    await appStateHandler('active');
  });

  expect(refreshAuthToken).toHaveBeenCalledTimes(1);
});
