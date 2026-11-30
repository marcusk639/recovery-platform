/**
 * The tap sources (RNFirebase opened/initial messages, notify-kit press events
 * in every app state) and the hub that hands one tap to Splash (S9a).
 */
jest.mock('react-native-notify-kit', () => require('react-native-notify-kit/jest-mock'));
jest.mock('../../../util/logging', () => ({ logException: jest.fn() }));

const mockMessaging = {
  getInitialNotification: jest.fn(async () => null as unknown),
  onNotificationOpenedApp: jest.fn((_cb: (m: unknown) => void) => jest.fn()),
};
jest.mock('@react-native-firebase/messaging', () => ({
  getMessaging: () => ({}),
  getInitialNotification: () => mockMessaging.getInitialNotification(),
  onNotificationOpenedApp: (_m: unknown, cb: (m: unknown) => void) =>
    mockMessaging.onNotificationOpenedApp(cb),
}));

import {
  handleNotificationBackgroundEvent,
  listenForNotificationTaps,
  onNotificationTap,
  registerNotificationBackgroundHandler,
  reportNotificationTap,
  resetNotificationTapsForTests,
} from '../notificationTaps';

// The library's Jest mock (required, not imported: only the notifications
// services import the library itself).
const { default: notifee, EventType } = jest.requireMock('react-native-notify-kit');

const notifeeInitial = notifee.getInitialNotification as jest.Mock;
const onForeground = notifee.onForegroundEvent as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  resetNotificationTapsForTests();
  notifeeInitial.mockResolvedValue(null);
  mockMessaging.getInitialNotification.mockResolvedValue(null);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('the tap hub', () => {
  it('hands a tap to the listener', () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    reportNotificationTap({ screen: 'residentPayment' });
    expect(listener).toHaveBeenCalledWith({ screen: 'residentPayment' });
  });

  it('holds a tap that comes before the listener (cold start) and hands it over once', () => {
    reportNotificationTap({ screen: 'paymentDashboard' });
    const listener = jest.fn();
    onNotificationTap(listener);
    onNotificationTap(listener);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ screen: 'paymentDashboard' });
  });

  it('drops a held tap older than a minute', () => {
    reportNotificationTap({ screen: 'paymentDashboard' }, 1_000);
    const listener = jest.fn();
    onNotificationTap(listener, 1_000 + 61_000);
    expect(listener).not.toHaveBeenCalled();
  });

  it('opens one tap once when two sources report it', () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    reportNotificationTap({ screen: 'residentPayment' }, 5_000);
    reportNotificationTap({ screen: 'residentPayment' }, 5_500);
    reportNotificationTap({ screen: 'residentPayment' }, 9_000);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("hands over the push's house with its screen", () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    reportNotificationTap({ screen: 'paymentDashboard', houseId: 'hB' });
    expect(listener).toHaveBeenCalledWith({ screen: 'paymentDashboard', houseId: 'hB' });
  });

  it('holds the house with a tap that comes before the listener', () => {
    reportNotificationTap({ screen: 'houseDisputes', houseId: 'hB' });
    const listener = jest.fn();
    onNotificationTap(listener);
    expect(listener).toHaveBeenCalledWith({ screen: 'houseDisputes', houseId: 'hB' });
  });

  it('opens taps on the same screen for two houses, but one tap on one house once', () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    reportNotificationTap({ screen: 'paymentDashboard', houseId: 'hA' }, 5_000);
    reportNotificationTap({ screen: 'paymentDashboard', houseId: 'hB' }, 5_100);
    reportNotificationTap({ screen: 'paymentDashboard', houseId: 'hB' }, 5_200);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenLastCalledWith({ screen: 'paymentDashboard', houseId: 'hB' });
  });

  it('ignores data with no allowed screen', () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    reportNotificationTap({ notifee: '{}' });
    reportNotificationTap({ screen: 'deleteAccount' });
    reportNotificationTap(undefined);
    expect(listener).not.toHaveBeenCalled();
  });

  it('stops handing taps to a listener that unsubscribed', () => {
    const listener = jest.fn();
    const off = onNotificationTap(listener);
    off();
    reportNotificationTap({ screen: 'residentPayment' });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('listenForNotificationTaps', () => {
  it('reports the push that cold-started the app (RNFirebase)', async () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    mockMessaging.getInitialNotification.mockResolvedValue({ data: { screen: 'paymentHistory' } });
    listenForNotificationTaps();
    await flush();
    expect(listener).toHaveBeenCalledWith({ screen: 'paymentHistory' });
  });

  it('reports the reminder or app-shown push that cold-started the app (notify-kit)', async () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    notifeeInitial.mockResolvedValue({
      notification: { id: 'r1', data: { screen: 'residentPayment', guestId: 'g1' } },
      pressAction: { id: 'default' },
    });
    listenForNotificationTaps();
    await flush();
    expect(listener).toHaveBeenCalledWith({ screen: 'residentPayment' });
  });

  it('reports a push opened from the background (RNFirebase)', () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    listenForNotificationTaps();
    const opened = mockMessaging.onNotificationOpenedApp.mock.calls[0][0];
    opened({ data: { screen: 'stripeSettings', houseId: 'h1' } });
    expect(listener).toHaveBeenCalledWith({ screen: 'stripeSettings', houseId: 'h1' });
  });

  it('reports a foreground press, and nothing for other notify-kit events', () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    listenForNotificationTaps();
    const handler = onForeground.mock.calls[0][0];
    handler({ type: EventType.DELIVERED, detail: { notification: { data: { screen: 'houseDisputes' } } } });
    expect(listener).not.toHaveBeenCalled();
    handler({ type: EventType.PRESS, detail: { notification: { data: { screen: 'houseDisputes' } } } });
    expect(listener).toHaveBeenCalledWith({ screen: 'houseDisputes' });
  });

  it('removes both listeners when stopped', () => {
    const offOpened = jest.fn();
    const offForeground = jest.fn();
    mockMessaging.onNotificationOpenedApp.mockReturnValueOnce(offOpened);
    onForeground.mockReturnValueOnce(offForeground);
    listenForNotificationTaps()();
    expect(offOpened).toHaveBeenCalled();
    expect(offForeground).toHaveBeenCalled();
  });
});

describe('handleNotificationBackgroundEvent', () => {
  it('is the handler registered for background events', () => {
    registerNotificationBackgroundHandler();
    expect(notifee.onBackgroundEvent).toHaveBeenCalledWith(handleNotificationBackgroundEvent);
  });


  it('reports a press made while the app was in the background', async () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    await handleNotificationBackgroundEvent({
      type: EventType.PRESS,
      detail: { notification: { data: { screen: 'residentPayment' } } },
    });
    expect(listener).toHaveBeenCalledWith({ screen: 'residentPayment' });
  });

  it('ignores a dismissal', async () => {
    const listener = jest.fn();
    onNotificationTap(listener);
    await handleNotificationBackgroundEvent({
      type: EventType.DISMISSED,
      detail: { notification: { data: { screen: 'residentPayment' } } },
    });
    expect(listener).not.toHaveBeenCalled();
  });
});
