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
 * opens (the account and its claims at that time). Anything else leaves the
 * user on their start screen, and the guarded screens check the house role
 * again (navigation/guardedScreens.ts).
 *
 * - A tap that names a house (`houseId`, every server push about a house)
 *   needs the role in THAT house, from the ID token's claims: resident screens
 *   the guest claim (and it is the account's own house), staff screens the
 *   admin or superAdmin claim, Stripe settings the superAdmin claim (a manager
 *   gets the payment dashboard instead, since Connect setup is the owner's).
 *   The app then switches the selected house to it, with the house switcher's
 *   own action, before it opens the screen. A house the account has no such
 *   claim in is never selected. The claims are the ID token's, so for the
 *   minutes until the claims-updates refresh lands (services/claimsUpdates.ts)
 *   a token from before a removal can still select a house the account just
 *   left. Accepted: the rules read the same token, but every callable and the
 *   refreshed token refuse it, and the guarded screens show only what the
 *   rules allow; nothing here forces a token refresh.
 * - A tap that names none (the rent reminder) opens the screen for the
 *   selected house, by the account's role flags.
 * - `webBilling` (the operator's subscription pushes) opens the billing page
 *   on the web, the paywall's link-out, for an account that owns a
 *   subscription only.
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
  webBilling: { audience: 'subscriptionOwner', route: null },
} as const;

export type TapScreen = keyof typeof TAP_SCREENS;

/** A tap: the screen, and the house the push is about when it names one. */
export interface TapTarget {
  screen: TapScreen;
  houseId?: string;
}

/** The account fields a tap decision reads (a subset of entities/User). */
export interface TapUser {
  isGuest?: boolean;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  isAnonymous?: boolean;
  potentialSuperAdmin?: boolean;
  /** The account's own house as a resident. */
  houseId?: string;
  subscriptionMetadata?: { subscriptionId?: string } | null;
}

/** Claim maps of houseId -> true (components/auth/auth.tsx Claims). */
export interface TapClaims {
  guest?: Record<string, boolean>;
  admin?: Record<string, boolean>;
  superAdmin?: Record<string, boolean>;
}

/** What a tap reads and does in the app (notificationTapEnv.ts builds it). */
export interface TapEnv {
  getUser: () => TapUser | null | undefined;
  getClaims: () => TapClaims | null | undefined;
  /** The house switcher's own action (selectHouseById); idempotent. */
  selectHouse: (houseId: string) => void;
  /** The paywall's billing link-out (webBilling.ts, my-account): whether the browser opened. */
  openBilling: () => Promise<boolean>;
}

export type TapAction = { kind: 'route'; route: Routes; houseId?: string } | { kind: 'webBilling' };

/** The allowed screen named by a message's data, or null. */
export function tapScreenOf(data: unknown): TapScreen | null {
  if (typeof data !== 'object' || data === null) return null;
  const screen = (data as Record<string, unknown>).screen;
  return typeof screen === 'string' && Object.prototype.hasOwnProperty.call(TAP_SCREENS, screen)
    ? (screen as TapScreen)
    : null;
}

/** The tap a message's data names (its screen, and its house if any), or null. */
export function tapTargetOf(data: unknown): TapTarget | null {
  const screen = tapScreenOf(data);
  if (!screen) return null;
  const houseId = (data as Record<string, unknown>).houseId;
  return typeof houseId === 'string' && houseId !== '' ? { screen, houseId } : { screen };
}

/**
 * The route a tap that names no house opens for this user, by role flags, or
 * null (stay on the start screen). `webBilling` is no route.
 */
export function tapDestination(screen: TapScreen, user: TapUser | null | undefined): Routes | null {
  if (!user || user.isAnonymous) return null;
  const { audience, route } = TAP_SCREENS[screen];
  if (route === null) return null;
  if (audience === 'resident') return user.isGuest ? route : null;
  if (!user.isAdmin && !user.isSuperAdmin) return null;
  if (audience === 'owner' && !user.isSuperAdmin) return Routes.PaymentDashboard;
  return route;
}

/** Whether a claim map holds this house (also the legacy array shape). */
function holds(claim: unknown, houseId: string): boolean {
  if (Array.isArray(claim)) return claim.includes(houseId);
  if (typeof claim !== 'object' || claim === null) return false;
  return (
    Object.prototype.hasOwnProperty.call(claim, houseId) &&
    (claim as Record<string, unknown>)[houseId] === true
  );
}

/** The route for a tap that names a house, by the claims in that house. */
function houseRoute(
  screen: TapScreen,
  houseId: string,
  user: TapUser,
  claims: TapClaims | null | undefined,
): Routes | null {
  const { audience, route } = TAP_SCREENS[screen];
  if (route === null || !claims) return null;
  if (audience === 'resident') {
    return holds(claims.guest, houseId) && user.houseId === houseId ? route : null;
  }
  const owner = holds(claims.superAdmin, houseId);
  if (!owner && !holds(claims.admin, houseId)) return null;
  if (audience === 'owner' && !owner) return Routes.PaymentDashboard;
  return route;
}

const ownsSubscription = (user: TapUser): boolean => {
  const id = user.subscriptionMetadata?.subscriptionId;
  return typeof id === 'string' && id !== '';
};

/** What a tap does for this account, or null (stay on the start screen). */
export function tapAction(
  target: TapTarget,
  user: TapUser | null | undefined,
  claims: TapClaims | null | undefined,
): TapAction | null {
  if (!user || user.isAnonymous) return null;
  if (TAP_SCREENS[target.screen].audience === 'subscriptionOwner') {
    return ownsSubscription(user) ? { kind: 'webBilling' } : null;
  }
  if (!target.houseId) {
    const route = tapDestination(target.screen, user);
    return route ? { kind: 'route', route } : null;
  }
  const route = houseRoute(target.screen, target.houseId, user, claims);
  return route ? { kind: 'route', route, houseId: target.houseId } : null;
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

/**
 * Does the action; resolves whether it opened. A house-scoped route always
 * selects its house first: the action is idempotent, and comparing with a
 * selection read a tick earlier could skip a switch that was needed.
 */
async function perform(action: TapAction, env: TapEnv): Promise<boolean> {
  if (action.kind === 'webBilling') return env.openBilling();
  if (action.houseId) env.selectHouse(action.houseId);
  navigationRef.current?.navigate(action.route as never);
  return true;
}

const POLL_MS = 250;
const GIVE_UP_MS = 10_000;

/**
 * Opens the tap once the signed-in navigator shows, for the role it is meant
 * for (selecting its house first when it names one). Resolves whether it
 * opened (for billing: whether the browser opened). Gives up after 10 s.
 */
export function openNotificationScreen(target: TapTarget, env: TapEnv): Promise<boolean> {
  return new Promise((resolve) => {
    const started = Date.now();
    const attempt = () => {
      if (signedInNavigatorShowing()) {
        const action = tapAction(target, env.getUser(), env.getClaims());
        if (action) {
          perform(action, env).then(resolve, () => resolve(false));
        } else {
          logDebug('notificationTap - not for this account; staying put');
          resolve(false);
        }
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
