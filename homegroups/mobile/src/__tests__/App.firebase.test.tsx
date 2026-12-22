/**
 * App.tsx's Firebase calls: Crashlytics setup, the two auth listeners (store +
 * notifications, Crashlytics user), the getStripePublishableKey callable that
 * App makes once on mount (main's #432), and the invite deep link's
 * joinGroupByInviteCode callable (operation log).
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code. The real App is required by absolute path because
 * jest.config.js maps `../App` imports to a stub. Auth is the dual-shape mock;
 * Crashlytics is the jest.setup.js mock; navigation and notifications are
 * stubbed. Crashlytics gets the uid and sign-in method only, never email.
 */
jest.mock('@react-native-firebase/auth', () =>
  require('../../__mocks__/firebase-modular/auth'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../__mocks__/firebase-modular/functions'),
);
// The navigator stub records the StripeReadyContext value screens would see.
const mockStripeReady: boolean[] = [];
jest.mock('../navigation/AppNavigator', () => () => {
  mockStripeReady.push(require('../hooks/stripeReady').useStripeReady());
  return null;
});
jest.mock('../services/notifications', () => ({
  NotificationService: {
    initialize: jest.fn(() => Promise.resolve()),
    cleanup: jest.fn(),
  },
  NotificationHandler: {
    setNavigationRef: jest.fn(),
    setupForegroundHandler: jest.fn(() => jest.fn()),
    setupNotificationOpenedHandler: jest.fn(() => jest.fn()),
    checkInitialNotification: jest.fn(),
    cleanup: jest.fn(),
  },
}));
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({children}: {children: React.ReactNode}) => children,
}));

import path from 'path';
import React from 'react';
import {Alert, Linking} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {
  getOpLog,
  resetOpLog,
  seedCall,
} from '../../__mocks__/firebase-modular/log';
import {NotificationService} from '../services/notifications';

const {
  instance,
  setCurrentUser,
} = require('../../__mocks__/firebase-modular/auth');
const mockCrashlytics = require('@react-native-firebase/crashlytics')();

const originalListen = instance.onAuthStateChanged;
const listen = jest.spyOn(instance, 'onAuthStateChanged');
const unsubscribes: jest.Mock[] = [];
const urlListeners: Array<(e: {url: string}) => void> = [];
const mounted: renderer.ReactTestRenderer[] = [];

async function mountApp() {
  const App = require(path.resolve(__dirname, '../../App')).default;
  let tree: renderer.ReactTestRenderer;
  await act(async () => {
    tree = renderer.create(<App />);
  });
  mounted.push(tree!);
  return tree!;
}

/** App fetches the Stripe key on mount, before anything else calls. */
const STRIPE_KEY_CALL = {op: 'call', path: 'getStripePublishableKey', data: {}};

const crashCalls = () =>
  ['setCrashlyticsCollectionEnabled', 'log', 'setUserId', 'setAttributes']
    .flatMap(name =>
      mockCrashlytics[name].mock.calls.map((args: unknown[], i: number) => ({
        order: mockCrashlytics[name].mock.invocationCallOrder[i],
        call: [name, ...args],
      })),
    )
    .sort((a, b) => a.order - b.order)
    .map(c => c.call);

beforeEach(() => {
  jest.clearAllMocks();
  resetOpLog();
  setCurrentUser(null);
  unsubscribes.length = 0;
  urlListeners.length = 0;
  listen.mockImplementation((cb: any) => {
    const stop = jest.fn(originalListen(cb));
    unsubscribes.push(stop);
    return stop;
  });
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null as any);
  jest.spyOn(Linking, 'addEventListener').mockImplementation(((
    type: string,
    cb: any,
  ) => {
    if (type === 'url') urlListeners.push(cb);
    return {remove: jest.fn()};
  }) as any);
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  ['log', 'warn', 'error'].forEach(k =>
    jest.spyOn(console, k as any).mockImplementation(() => {}),
  );
});

afterEach(() => {
  mounted.splice(0).forEach(tree => act(() => tree.unmount()));
});

it('enables Crashlytics, logs the start, and marks a signed-out user', async () => {
  const tree = await mountApp();
  mounted.pop();

  expect(listen).toHaveBeenCalledTimes(2);
  expect(crashCalls()).toEqual([
    ['setCrashlyticsCollectionEnabled', true],
    ['log', 'App started'],
    ['setUserId', ''],
    ['log', 'User signed out'],
  ]);
  expect(NotificationService.cleanup).toHaveBeenCalled();
  expect(NotificationService.initialize).not.toHaveBeenCalled();

  act(() => tree.unmount());
  expect(unsubscribes.map(stop => stop.mock.calls.length)).toEqual([1, 1]);
});

it('on sign-in sets the uid and sign-in method only, and starts notifications', async () => {
  await mountApp();
  jest.clearAllMocks();

  await act(async () => {
    setCurrentUser({
      uid: 'u1',
      email: 'pat@example.test',
      providerData: [{providerId: 'google.com', email: 'pat@example.test'}],
    });
  });

  expect(crashCalls()).toEqual([
    ['setUserId', 'u1'],
    ['setAttributes', {signInMethod: 'google.com'}],
    ['log', 'User signed in: u1'],
  ]);
  expect(NotificationService.initialize).toHaveBeenCalledTimes(1);
});

it('a user with no provider data is "unknown"', async () => {
  await mountApp();
  jest.clearAllMocks();
  await act(async () => {
    setCurrentUser({uid: 'u2', providerData: []});
  });
  expect(mockCrashlytics.setAttributes.mock.calls).toEqual([
    [{signInMethod: 'unknown'}],
  ]);
});

it('an invite link asks a signed-out user to sign in and calls nothing for it', async () => {
  await mountApp();

  await act(async () => {
    urlListeners.forEach(cb => cb({url: 'homegroups-app://join?code=ABC123'}));
  });

  expect(Alert.alert).toHaveBeenCalledWith(
    'Please Sign In',
    'You need to be signed in to join a group.',
    expect.any(Array),
  );
  expect(getOpLog()).toEqual([STRIPE_KEY_CALL]);
});

it('an invite link joins with the code once signed in', async () => {
  seedCall('joinGroupByInviteCode', {
    success: true,
    groupId: 'g1',
    message: 'ok',
  });
  await mountApp();
  await act(async () => {
    setCurrentUser({uid: 'u1', providerData: []});
  });

  await act(async () => {
    urlListeners.forEach(cb => cb({url: 'homegroups-app://join?code=ABC123'}));
  });

  expect(getOpLog()).toEqual([
    STRIPE_KEY_CALL,
    {op: 'call', path: 'joinGroupByInviteCode', data: {code: 'ABC123'}},
  ]);
});

it('initialises Stripe and marks payments ready once the server key loads', async () => {
  seedCall('getStripePublishableKey', {publishableKey: 'pk_test_abc'});
  const {StripeProvider, initStripe} = require('@stripe/stripe-react-native');
  mockStripeReady.length = 0;

  const tree = await mountApp();
  await act(async () => {});

  expect(getOpLog()).toEqual([STRIPE_KEY_CALL]);
  expect(tree.root.findByType(StripeProvider).props.publishableKey).toBe(
    'pk_test_abc',
  );
  expect(mockStripeReady.length).toBeGreaterThan(0);
  expect(mockStripeReady[mockStripeReady.length - 1]).toBe(true);
  expect(initStripe).toHaveBeenCalledTimes(1);
  expect(initStripe).toHaveBeenCalledWith({publishableKey: 'pk_test_abc'});
});

it('keeps payments not ready and Stripe uninitialised without a key', async () => {
  // Unseeded, the callable returns no publishable key.
  const {StripeProvider, initStripe} = require('@stripe/stripe-react-native');
  mockStripeReady.length = 0;

  const tree = await mountApp();
  await act(async () => {});

  expect(tree.root.findByType(StripeProvider).props.publishableKey).toBe('');
  expect(mockStripeReady.length).toBeGreaterThan(0);
  expect(mockStripeReady[mockStripeReady.length - 1]).toBe(false);
  expect(initStripe).not.toHaveBeenCalled();
});

it('mounts a dark-content StatusBar at the root', async () => {
  // Under Android edge-to-edge the status bar is transparent over light
  // screens; without a root default its icons were white on white.
  const {StatusBar} = require('react-native');
  const tree = await mountApp();

  expect(
    tree.root.findAll(
      n => n.type === StatusBar && n.props.barStyle === 'dark-content',
    ),
  ).not.toHaveLength(0);
});

it('passes the container props that keep v6 child navigation', async () => {
  // React Navigation 7 needs navigationInChildEnabled for the app's
  // navigate() calls into child navigators (reactNavigation7.test.tsx).
  const {NavigationContainer} = require('@react-navigation/native');
  const tree = await mountApp();

  expect(tree.root.findByType(NavigationContainer).props).toMatchObject({
    navigationInChildEnabled: true,
  });
});
