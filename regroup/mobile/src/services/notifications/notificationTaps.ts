/**
 * notificationTaps.ts
 *
 * Collects notification taps from every source and hands each to one
 * listener (Splash, which routes it through deliverAppLink, S9a):
 *
 *   - RNFirebase: getInitialNotification (a push that cold-started the app)
 *     and onNotificationOpenedApp (a push opened from the background), for
 *     pushes the OS showed;
 *   - notify-kit: getInitialNotification, onForegroundEvent PRESS and
 *     onBackgroundEvent PRESS, for the rent reminder
 *     and pushes the app showed, and on iOS for remote pushes too (notify-kit
 *     handles their taps by default). The background handler is registered
 *     at startup (index.js, registerNotificationBackgroundHandler).
 *
 * One tap can arrive through two of these, so a repeat of the same screen
 * within 3 s is dropped. A tap before the listener exists (cold start,
 * background press) is held for up to a minute. Payloads are never logged.
 */
import {
  getInitialNotification,
  getMessaging,
  onNotificationOpenedApp,
} from '@react-native-firebase/messaging';
import notifee, { EventType, type Event } from 'react-native-notify-kit';
import { logException } from '../../util/logging';
import { tapScreenOf, type TapScreen } from './notificationTap';

type Listener = (screen: TapScreen) => void;

const REPEAT_MS = 3_000;
const HOLD_MS = 60_000;

let listener: Listener | null = null;
let held: { screen: TapScreen; at: number } | null = null;
let last: { screen: TapScreen; at: number } | null = null;

export function reportNotificationTap(data: unknown, now: number = Date.now()): void {
  const screen = tapScreenOf(data);
  if (!screen) return;
  if (last && last.screen === screen && now - last.at < REPEAT_MS) return;
  last = { screen, at: now };
  if (listener) listener(screen);
  else held = { screen, at: now };
}

/** Sets the one listener; a held tap under a minute old is handed to it now. */
export function onNotificationTap(next: Listener, now: number = Date.now()): () => void {
  listener = next;
  const pending = held;
  held = null;
  if (pending && now - pending.at <= HOLD_MS) next(pending.screen);
  return () => {
    if (listener === next) listener = null;
  };
}

const pressedData = ({ type, detail }: Event): unknown =>
  type === EventType.PRESS ? detail.notification?.data : undefined;

/** notify-kit's background handler: a press made while backgrounded. */
export async function handleNotificationBackgroundEvent(event: Event): Promise<void> {
  reportNotificationTap(pressedData(event));
}

/** Registers the background handler; index.js calls it once, at startup. */
export function registerNotificationBackgroundHandler(): void {
  notifee.onBackgroundEvent(handleNotificationBackgroundEvent);
}

/** Starts listening to every tap source; returns the function that stops it. */
export function listenForNotificationTaps(): () => void {
  const messaging = getMessaging();
  getInitialNotification(messaging)
    .then((message) => reportNotificationTap(message?.data))
    .catch((error) => logException(error, 'notifications - initial push read failed'));
  notifee
    .getInitialNotification()
    .then((initial) => reportNotificationTap(initial?.notification?.data))
    .catch((error) => logException(error, 'notifications - initial notification read failed'));

  const offOpened = onNotificationOpenedApp(messaging, (message) =>
    reportNotificationTap(message?.data),
  );
  const offForeground = notifee.onForegroundEvent((event) =>
    reportNotificationTap(pressedData(event)),
  );
  return () => {
    offOpened();
    offForeground();
  };
}

export function resetNotificationTapsForTests(): void {
  listener = null;
  held = null;
  last = null;
}
