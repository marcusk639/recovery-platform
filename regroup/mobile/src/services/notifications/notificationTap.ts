/**
 * notificationTap.ts
 *
 * Where a tap on a push or on the rent reminder opens the app (S9a). The
 * message data carries `screen` (and `houseId`): the server's list is
 * `PushScreen` in regroup/functions/src/util/pushTarget.ts, the rent reminder
 * sets `residentPayment` itself (rentReminder.ts). Keep TAP_SCREENS equal to
 * that list: a screen not on it opens nothing.
 *
 * The tap opens the screen only for the role it is meant for, decided when it
 * opens (the user at that time): resident screens for a resident, staff
 * screens for staff, Stripe settings for the owner (a manager gets the payment
 * dashboard instead, since Connect setup is the owner's). Anything else leaves
 * the user on their start screen. The guarded screens check the house role
 * again (navigation/guardedScreens.ts). The screen shows the selected house,
 * not necessarily the push's `houseId`.
 *
 * Nothing about the user or the message is logged.
 */
import { navigationRef } from '../../navigation/improved-navigation-service';
import { Routes } from '../../navigation/types';
import { logDebug } from '../../util/simple-debug-logger';

const TAP_SCREENS = {
  residentPayment: { audience: 'resident', route: Routes.ResidentPayment },
  paymentHistory: { audience: 'resident', route: Routes.PaymentHistory },
  paymentDashboard: { audience: 'staff', route: Routes.PaymentDashboard },
  stripeSettings: { audience: 'owner', route: Routes.StripeSettings },
  houseDisputes: { audience: 'staff', route: Routes.HouseDisputes },
  applicationList: { audience: 'staff', route: Routes.ApplicationList },
} as const;

export type TapScreen = keyof typeof TAP_SCREENS;

/** The role flags a tap decision reads (a subset of entities/User). */
export interface TapUser {
  isGuest?: boolean;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  isAnonymous?: boolean;
}

/** The allowed screen named by a message's data, or null. */
export function tapScreenOf(data: unknown): TapScreen | null {
  if (typeof data !== 'object' || data === null) return null;
  const screen = (data as Record<string, unknown>).screen;
  return typeof screen === 'string' && Object.prototype.hasOwnProperty.call(TAP_SCREENS, screen)
    ? (screen as TapScreen)
    : null;
}

/** The route a tap opens for this user, or null (stay on the start screen). */
export function tapDestination(screen: TapScreen, user: TapUser | null | undefined): Routes | null {
  if (!user || user.isAnonymous) return null;
  const { audience, route } = TAP_SCREENS[screen];
  if (audience === 'resident') return user.isGuest ? route : null;
  if (!user.isAdmin && !user.isSuperAdmin) return null;
  if (audience === 'owner' && !user.isSuperAdmin) return Routes.PaymentDashboard;
  return route;
}

/**
 * Whether the signed-in navigator is showing: ready, and its root route is not
 * the sign-in stack. At a cold start the navigator mounts after Splash, and
 * after a sign-in it remounts on the landing screen before resetting to the
 * user's start route (signedInNavigation.ts), so a tap opened earlier would be
 * reset away.
 */
function signedInNavigatorShowing(): boolean {
  const nav = navigationRef.current;
  if (!nav?.isReady()) return false;
  const root = nav.getRootState();
  const name = root?.routes?.[root.index ?? 0]?.name;
  return !!name && name !== Routes.PriorAuth;
}

const POLL_MS = 250;
const GIVE_UP_MS = 10_000;

/**
 * Opens the tap's screen once the signed-in navigator shows, for the role it
 * is meant for. Resolves whether it opened. Gives up after 10 s.
 */
export function openNotificationScreen(
  screen: TapScreen,
  getUser: () => TapUser | null | undefined,
): Promise<boolean> {
  return new Promise((resolve) => {
    const started = Date.now();
    const attempt = () => {
      if (signedInNavigatorShowing()) {
        const route = tapDestination(screen, getUser());
        if (route) navigationRef.current?.navigate(route as never);
        else logDebug('notificationTap - not for this account; staying put');
        resolve(route !== null);
      } else if (Date.now() - started >= GIVE_UP_MS) {
        logDebug('notificationTap - the app never reached a signed-in screen');
        resolve(false);
      } else {
        setTimeout(attempt, POLL_MS);
      }
    };
    attempt();
  });
}
