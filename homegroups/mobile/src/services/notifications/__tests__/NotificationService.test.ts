/**
 * NotificationService's FCM calls, on the dual-shape messaging mock
 * (__mocks__/firebase-modular/messaging.js), whose namespaced and modular
 * entry points reach the same instance methods spied on here.
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: permission checks against AuthorizationStatus, the
 * token stored through updateFcmToken for the signed-in user only, the
 * token-refresh listener and its unsubscribe, delete and topic calls, and the
 * swallowed failures.
 */
jest.mock('@react-native-firebase/messaging', () =>
  require('../../../../__mocks__/firebase-modular/messaging'),
);

const mockState = {auth: {user: null as null | {uid: string}}};
const mockDispatch = jest.fn((action: unknown) => Promise.resolve(action));
jest.mock('../../../store', () => ({
  store: {
    getState: () => mockState,
    dispatch: (action: unknown) => mockDispatch(action),
  },
}));
jest.mock('../../../store/slices/authSlice', () => ({
  updateFcmToken: (arg: unknown) => ({type: 'auth/updateFcmToken', arg}),
}));

import {Platform, PermissionsAndroid} from 'react-native';
import {NotificationService} from '../NotificationService';

const {
  instance,
  AuthorizationStatus,
} = require('../../../../__mocks__/firebase-modular/messaging');

const setOS = (os: string, version?: number) => {
  Object.defineProperty(Platform, 'OS', {value: os, configurable: true});
  if (version !== undefined) {
    Object.defineProperty(Platform, 'Version', {
      value: version,
      configurable: true,
    });
  }
};

beforeEach(() => {
  jest.restoreAllMocks();
  mockDispatch.mockClear();
  mockState.auth.user = null;
  NotificationService.cleanup();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  setOS('ios');
});

describe('requestPermission', () => {
  it.each([
    [AuthorizationStatus.AUTHORIZED, true],
    [AuthorizationStatus.PROVISIONAL, true],
    [AuthorizationStatus.DENIED, false],
    [AuthorizationStatus.NOT_DETERMINED, false],
  ])('iOS status %s → %s', async (status, expected) => {
    const request = jest
      .spyOn(instance, 'requestPermission')
      .mockResolvedValue(status);

    await expect(NotificationService.requestPermission()).resolves.toBe(
      expected,
    );
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]).toEqual([]);
  });

  it('Android 13+ asks for POST_NOTIFICATIONS and never calls FCM', async () => {
    setOS('android', 33);
    const request = jest.spyOn(instance, 'requestPermission');
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('granted');

    await expect(NotificationService.requestPermission()).resolves.toBe(true);
    expect(request).not.toHaveBeenCalled();
  });

  it('a failed request is false', async () => {
    jest.spyOn(instance, 'requestPermission').mockRejectedValue(new Error('x'));
    await expect(NotificationService.requestPermission()).resolves.toBe(false);
  });
});

describe('hasPermission', () => {
  it.each([
    [AuthorizationStatus.AUTHORIZED, true],
    [AuthorizationStatus.PROVISIONAL, true],
    [AuthorizationStatus.DENIED, false],
  ])('status %s → %s', async (status, expected) => {
    jest.spyOn(instance, 'hasPermission').mockResolvedValue(status);
    await expect(NotificationService.hasPermission()).resolves.toBe(expected);
  });

  it('a failed check is false', async () => {
    jest.spyOn(instance, 'hasPermission').mockRejectedValue(new Error('x'));
    await expect(NotificationService.hasPermission()).resolves.toBe(false);
  });
});

describe('getToken', () => {
  it('returns the FCM token, asked for with no options', async () => {
    const get = jest
      .spyOn(instance, 'getToken')
      .mockResolvedValue('tok-123456789012345678901');
    await expect(NotificationService.getToken()).resolves.toBe(
      'tok-123456789012345678901',
    );
    expect(get.mock.calls).toEqual([[]]);
  });

  it('a failed read is null', async () => {
    jest.spyOn(instance, 'getToken').mockRejectedValue(new Error('x'));
    await expect(NotificationService.getToken()).resolves.toBeNull();
  });
});

describe('initialize', () => {
  it('stores the token for the signed-in user and listens for refreshes', async () => {
    mockState.auth.user = {uid: 'u1'};
    jest
      .spyOn(instance, 'requestPermission')
      .mockResolvedValue(AuthorizationStatus.AUTHORIZED);
    jest.spyOn(instance, 'getToken').mockResolvedValue('tok-1');
    const unsubscribe = jest.fn();
    const onRefresh = jest
      .spyOn(instance, 'onTokenRefresh')
      .mockReturnValue(unsubscribe);

    await NotificationService.initialize();

    expect(mockDispatch.mock.calls[0][0]).toEqual({
      type: 'auth/updateFcmToken',
      arg: {userId: 'u1', token: 'tok-1'},
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);

    await onRefresh.mock.calls[0][0]('tok-2');
    expect(mockDispatch.mock.calls[1][0]).toEqual({
      type: 'auth/updateFcmToken',
      arg: {userId: 'u1', token: 'tok-2'},
    });

    await NotificationService.initialize();
    expect(onRefresh).toHaveBeenCalledTimes(1);

    NotificationService.cleanup();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('stores nothing when nobody is signed in', async () => {
    jest
      .spyOn(instance, 'requestPermission')
      .mockResolvedValue(AuthorizationStatus.AUTHORIZED);
    jest.spyOn(instance, 'getToken').mockResolvedValue('tok-1');
    const onRefresh = jest
      .spyOn(instance, 'onTokenRefresh')
      .mockReturnValue(jest.fn());

    await NotificationService.initialize();
    expect(mockDispatch).not.toHaveBeenCalled();

    await onRefresh.mock.calls[0][0]('tok-2');
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('without permission, reads no token and sets no listener', async () => {
    mockState.auth.user = {uid: 'u1'};
    jest
      .spyOn(instance, 'requestPermission')
      .mockResolvedValue(AuthorizationStatus.DENIED);
    const get = jest.spyOn(instance, 'getToken');
    const onRefresh = jest.spyOn(instance, 'onTokenRefresh');

    await NotificationService.initialize();

    expect(get).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });
});

describe('deleteToken and topics', () => {
  it('deletes the token with no options and swallows a failure', async () => {
    const del = jest
      .spyOn(instance, 'deleteToken')
      .mockResolvedValue(undefined);
    await NotificationService.deleteToken();
    expect(del.mock.calls).toEqual([[]]);

    del.mockRejectedValueOnce(new Error('x'));
    await expect(NotificationService.deleteToken()).resolves.toBeUndefined();
  });

  it('subscribes and unsubscribes by topic name and swallows failures', async () => {
    const sub = jest
      .spyOn(instance, 'subscribeToTopic')
      .mockResolvedValue(undefined);
    const unsub = jest
      .spyOn(instance, 'unsubscribeFromTopic')
      .mockResolvedValue(undefined);

    await NotificationService.subscribeToTopic('group_g1');
    await NotificationService.unsubscribeFromTopic('group_g1');
    expect(sub.mock.calls).toEqual([['group_g1']]);
    expect(unsub.mock.calls).toEqual([['group_g1']]);

    sub.mockRejectedValueOnce(new Error('x'));
    unsub.mockRejectedValueOnce(new Error('x'));
    await expect(
      NotificationService.subscribeToTopic('t'),
    ).resolves.toBeUndefined();
    await expect(
      NotificationService.unsubscribeFromTopic('t'),
    ).resolves.toBeUndefined();
  });
});
