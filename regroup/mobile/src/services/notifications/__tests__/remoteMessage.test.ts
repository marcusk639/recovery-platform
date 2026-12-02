/**
 * remoteMessage.test.ts
 *
 * displayRemoteMessage shows a foreground FCM message whose data carries a
 * Notifee-shaped `notifee` JSON payload (the server contract in
 * regroup/functions/src/util/pushMessage.ts), after the Android channels
 * exist, with the same iOS foreground presentation the AppDelegate used.
 */
jest.mock('react-native-notify-kit', () => require('react-native-notify-kit/jest-mock'));
jest.mock('../channels', () => ({ ensureNotificationChannels: jest.fn() }));
jest.mock('../../../util/logging', () => ({ logException: jest.fn() }));

import { Platform } from 'react-native';
import notifee from 'react-native-notify-kit';
import { ensureNotificationChannels } from '../channels';
import { logException } from '../../../util/logging';
import { displayRemoteMessage } from '../remoteMessage';
import { tapTargetOf } from '../notificationTap';
// The library's own Android validator (not mocked): what displayNotification
// sends to native. A deep path the package's types don't declare.
const { default: validateAndroidNotification } = jest.requireActual(
  'react-native-notify-kit/dist/validators/validateAndroidNotification',
) as { default: (android: unknown) => { pressAction?: unknown } };
import type { RemoteMessage } from '../../../../firebase-setup';

const display = notifee.displayNotification as jest.Mock;
const ensureChannels = ensureNotificationChannels as jest.Mock;
const log = logException as jest.Mock;

const PAYLOAD = {
  title: 'Chore due',
  body: 'Kitchen, by 6pm',
  data: { screen: 'chores' },
  android: { channelId: 'default' },
};

const message = (data: RemoteMessage['data']) => ({ data }) as RemoteMessage;

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  jest.clearAllMocks();
  ensureChannels.mockResolvedValue(undefined);
  display.mockResolvedValue('notification-id');
});

describe('displayRemoteMessage', () => {
  it('displays the parsed payload with banner, sound, badge and list in the iOS foreground', async () => {
    await displayRemoteMessage(message({ notifee: JSON.stringify(PAYLOAD) }));

    expect(display).toHaveBeenCalledTimes(1);
    expect(display).toHaveBeenCalledWith({
      ...PAYLOAD,
      ios: {
        foregroundPresentationOptions: { banner: true, sound: true, badge: true, list: true },
      },
    });
    expect(log).not.toHaveBeenCalled();
  });

  it('waits for the Android channels before displaying', async () => {
    let channelsReady: () => void = () => {};
    ensureChannels.mockReturnValue(
      new Promise<void>((resolve) => {
        channelsReady = resolve;
      }),
    );

    const pending = displayRemoteMessage(message({ notifee: JSON.stringify(PAYLOAD) }));
    await flush();
    expect(display).not.toHaveBeenCalled();

    channelsReady();
    await pending;
    expect(display).toHaveBeenCalledTimes(1);
  });

  it('logs malformed JSON with a static context, displays nothing and resolves', async () => {
    const malformed = '{"title": "Rent for Jane Doe" ';

    await expect(displayRemoteMessage(message({ notifee: malformed }))).resolves.toBeUndefined();

    expect(display).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.any(Error), expect.any(String));
    expect(JSON.stringify(log.mock.calls[0])).not.toContain('Jane');
    expect(String(log.mock.calls[0][0].message)).not.toContain('Jane');
  });

  it('logs a payload that is not an object and displays nothing', async () => {
    await displayRemoteMessage(message({ notifee: JSON.stringify('just a string') }));

    expect(display).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledTimes(1);
  });

  // sendNotification also sends a notification block, for the background.
  // iOS presents that block in the foreground itself (firebase.json's
  // messaging_ios_foreground_presentation_options), so a second banner from
  // here would be a duplicate. Android shows nothing in the foreground.
  describe('a message that also has a notification block', () => {
    const both = {
      data: { notifee: JSON.stringify(PAYLOAD) },
      notification: { title: PAYLOAD.title, body: PAYLOAD.body },
    } as RemoteMessage;
    const os = Platform.OS;
    afterEach(() => {
      Platform.OS = os;
    });

    it('is left to iOS, which presents it in the foreground', async () => {
      Platform.OS = 'ios';
      await displayRemoteMessage(both);

      expect(display).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
    });

    it('is displayed on Android, where FCM shows nothing in the foreground', async () => {
      Platform.OS = 'android';
      await displayRemoteMessage(both);

      expect(display).toHaveBeenCalledTimes(1);
    });
  });

  describe('a money push as regroup/functions sends it (util/pushMessage.ts, S16)', () => {
    // The rent-received push to house money staff, exactly as the server
    // builds it: notification block, notifee JSON, and the tap target both at
    // the top level and in the notifee data.
    const target = { screen: 'paymentDashboard', houseId: 'house-1' };
    const moneyPush = {
      notification: { title: 'Rent Payment Received', body: '$100.00 received' },
      data: {
        ...target,
        notifee: JSON.stringify({
          title: 'Rent Payment Received',
          body: '$100.00 received',
          data: target,
          android: { channelId: 'default-channel-id', pressAction: { id: 'default' } },
        }),
      },
    } as unknown as RemoteMessage;
    const os = Platform.OS;
    afterEach(() => {
      Platform.OS = os;
    });

    it('is shown in the Android foreground on the channel the app creates, and a tap opens its screen', async () => {
      Platform.OS = 'android';
      await displayRemoteMessage(moneyPush);

      expect(display).toHaveBeenCalledTimes(1);
      const shown = display.mock.calls[0][0];
      expect(shown).toEqual(
        expect.objectContaining({
          title: 'Rent Payment Received',
          body: '$100.00 received',
          // The press action is what makes a tap open the app and fire PRESS;
          // without it upstream Notifee does nothing on a tap.
          android: { channelId: 'default-channel-id', pressAction: { id: 'default' } },
        }),
      );
      // What notify-kit hands the native layer: a press action that launches
      // the app's activity, so the tap reaches notificationTaps' PRESS handler.
      expect(validateAndroidNotification(shown.android).pressAction).toEqual({
        id: 'default',
        launchActivity: 'default',
      });
      // A PRESS on the shown notification hands its data to tapTargetOf.
      expect(tapTargetOf(shown.data)).toEqual(target);
    });

    it('is left to iOS, which presents it itself; a tap there reads the top-level data', async () => {
      Platform.OS = 'ios';
      await displayRemoteMessage(moneyPush);

      expect(display).not.toHaveBeenCalled();
      expect(tapTargetOf(moneyPush.data)).toEqual(target);
    });
  });

  it('ignores a message without a notifee payload', async () => {
    await displayRemoteMessage(message({}));
    await displayRemoteMessage({} as RemoteMessage);

    expect(display).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('logs a native display rejection without the payload and resolves', async () => {
    display.mockRejectedValueOnce(new Error('native failure'));

    await expect(
      displayRemoteMessage(message({ notifee: JSON.stringify(PAYLOAD) })),
    ).resolves.toBeUndefined();

    expect(log).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(log.mock.calls[0]);
    expect(logged).not.toContain('Chore due');
    expect(logged).not.toContain('Kitchen');
  });
});
