/**
 * NotificationHandler's FCM listeners, on the dual-shape messaging mock
 * (__mocks__/firebase-modular/messaging.js).
 *
 * Characterization for the modular RNFirebase move (plan Task 7d), written on
 * the namespaced code: one onMessage / onNotificationOpenedApp listener at a
 * time (a re-setup unsubscribes the previous one), the returned and cleanup
 * unsubscribes, the foreground alert, the opened-app and quit-state taps and
 * their delays, and the swallowed getInitialNotification failure.
 */
jest.mock('@react-native-firebase/messaging', () =>
  require('../../../../__mocks__/firebase-modular/messaging'),
);

import {Alert} from 'react-native';
import {NotificationHandler} from '../NotificationHandler';

const {instance} = require('../../../../__mocks__/firebase-modular/messaging');

const navigation = {navigate: jest.fn()};
const announcement = {type: 'announcement', groupId: 'g1', groupName: 'Home'};
const toAnnouncements = [
  'Main',
  {
    screen: 'Home',
    params: {
      screen: 'GroupAnnouncements',
      params: {groupId: 'g1', groupName: 'Home'},
    },
  },
];

beforeEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  navigation.navigate.mockClear();
  NotificationHandler.cleanup();
  NotificationHandler.setNavigationRef(navigation);
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

describe('setupForegroundHandler', () => {
  it('registers one onMessage listener and its unsubscribe ends it', () => {
    const first = jest.fn();
    const second = jest.fn();
    const onMessage = jest
      .spyOn(instance, 'onMessage')
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);

    NotificationHandler.setupForegroundHandler();
    const stop = NotificationHandler.setupForegroundHandler();

    expect(onMessage).toHaveBeenCalledTimes(2);
    expect(onMessage.mock.calls[0]).toHaveLength(1);
    expect(first).toHaveBeenCalledTimes(1);

    stop();
    expect(second).toHaveBeenCalledTimes(1);
    stop();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('shows the message as an alert whose View action navigates', async () => {
    const onMessage = jest
      .spyOn(instance, 'onMessage')
      .mockReturnValue(jest.fn());
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    NotificationHandler.setupForegroundHandler();

    await onMessage.mock.calls[0][0]({
      notification: {title: 'New announcement', body: 'Read it'},
      data: announcement,
    });

    expect(alert.mock.calls[0][0]).toBe('New announcement');
    expect(alert.mock.calls[0][1]).toBe('Read it');
    const buttons = alert.mock.calls[0][2] as any[];
    expect(buttons.map(b => b.text)).toEqual(['Dismiss', 'View']);
    buttons[1].onPress();
    expect(navigation.navigate.mock.calls).toEqual([toAnnouncements]);
  });
});

describe('setupNotificationOpenedHandler', () => {
  it('registers one listener, navigates 500 ms after a tap, and unsubscribes', () => {
    jest.useFakeTimers();
    const first = jest.fn();
    const second = jest.fn();
    const onOpened = jest
      .spyOn(instance, 'onNotificationOpenedApp')
      .mockReturnValueOnce(first)
      .mockReturnValueOnce(second);

    NotificationHandler.setupNotificationOpenedHandler();
    const stop = NotificationHandler.setupNotificationOpenedHandler();
    expect(first).toHaveBeenCalledTimes(1);

    onOpened.mock.calls[1][0]({data: announcement});
    jest.advanceTimersByTime(499);
    expect(navigation.navigate).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(navigation.navigate.mock.calls).toEqual([toAnnouncements]);

    stop();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('checkInitialNotification', () => {
  it('navigates 1500 ms after a quit-state notification', async () => {
    jest.useFakeTimers();
    const initial = jest
      .spyOn(instance, 'getInitialNotification')
      .mockResolvedValue({data: announcement});

    await NotificationHandler.checkInitialNotification();
    expect(initial.mock.calls).toEqual([[]]);
    jest.advanceTimersByTime(1499);
    expect(navigation.navigate).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(navigation.navigate.mock.calls).toEqual([toAnnouncements]);
  });

  it('does nothing without a notification and swallows a failure', async () => {
    jest.useFakeTimers();
    const initial = jest
      .spyOn(instance, 'getInitialNotification')
      .mockResolvedValue(null);
    await NotificationHandler.checkInitialNotification();

    initial.mockRejectedValueOnce(new Error('x'));
    await expect(
      NotificationHandler.checkInitialNotification(),
    ).resolves.toBeUndefined();
    jest.runAllTimers();
    expect(navigation.navigate).not.toHaveBeenCalled();
  });
});

it('cleanup ends both listeners once', () => {
  const fg = jest.fn();
  const opened = jest.fn();
  jest.spyOn(instance, 'onMessage').mockReturnValue(fg);
  jest.spyOn(instance, 'onNotificationOpenedApp').mockReturnValue(opened);
  NotificationHandler.setupForegroundHandler();
  NotificationHandler.setupNotificationOpenedHandler();

  NotificationHandler.cleanup();
  NotificationHandler.cleanup();

  expect(fg).toHaveBeenCalledTimes(1);
  expect(opened).toHaveBeenCalledTimes(1);
});
