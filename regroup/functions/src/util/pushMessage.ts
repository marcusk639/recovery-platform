/**
 * The part of every FCM message the Regroup app depends on, for every sender
 * (S16: money pushes built without it were never shown on an Android phone
 * with the app open).
 *
 * - `notification`: what the OS shows with the app in the background (the
 *   app's background handler is a no-op, and iOS doesn't deliver data-only
 *   pushes to a backgrounded app). On iOS it is also what RNFirebase presents
 *   in the foreground (mobile firebase.json).
 * - `data.notifee`: what the app shows itself in the Android foreground, where
 *   FCM shows nothing (mobile src/services/notifications/remoteMessage.ts,
 *   which ignores a message without it).
 * - The routing data (`screen`, `houseId`, util/pushTarget.ts) goes in both:
 *   the top-level data is what a tap on the OS-shown notification hands the
 *   app, the notifee data what a tap on the app-shown one does
 *   (notificationTaps.ts).
 * - The channel is `default-channel-id`, the one the app creates at startup;
 *   an id the app never created falls back to Android's "Miscellaneous".
 * - The notifee `pressAction` `default` opens the app on a tap of the
 *   app-shown push and fires the PRESS event the tap routing reads. Upstream
 *   Notifee does neither without it; react-native-notify-kit 10.10.0 fills
 *   it in, but the payload names it, as rentReminder.ts does, so a library
 *   change can't silently break taps.
 *
 * Dependency-free, so every sender can import it.
 */

export const DEFAULT_CHANNEL_ID = "default-channel-id";
const DEFAULT_PRESS_ACTION = { id: "default" };

export interface PushContent {
  title: string;
  body: string;
  /** Sent at the top level and in the notifee data. FCM data values are strings. */
  data?: Record<string, string>;
  /**
   * Extra data for the notifee copy only; `data` wins on a shared key. Strings
   * only: react-native-notify-kit refuses any other value, and the push is
   * then not shown in the Android foreground.
   */
  notifeeOnly?: Record<string, string>;
}

export interface PushMessageParts {
  notification: { title: string; body: string };
  android: { notification: { channelId: string } };
  data: Record<string, string> & { notifee: string };
}

/** Spread into `messaging.send({ token, ... })` or `sendEachForMulticast`. */
export function pushMessage(content: PushContent): PushMessageParts {
  const { title, body, data, notifeeOnly } = content;
  const notifeeData = data || notifeeOnly ? { ...notifeeOnly, ...data } : undefined;
  return {
    notification: { title, body },
    android: { notification: { channelId: DEFAULT_CHANNEL_ID } },
    data: {
      ...data,
      notifee: JSON.stringify({
        title,
        body,
        ...(notifeeData ? { data: notifeeData } : {}),
        android: { channelId: DEFAULT_CHANNEL_ID, pressAction: DEFAULT_PRESS_ACTION },
      }),
    },
  };
}
