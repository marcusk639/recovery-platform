import { useQuery } from '@tanstack/react-query';
import { useAppSelector } from '../state/store';
import { useSelectedHouse } from './useSelectedHouse';
import { logException } from '../util/logging';
import { getDoc } from '@react-native-firebase/firestore';
import { paywallConfigRef } from '../services/paywall';
import { toDateSafe } from '../util/firestore';
import { User } from '../entities/User';
import { auth } from '../../firebase-setup';
import { getRolesFromClaims } from '../util/roles';
import { useHouseMoneyAccess } from '../state/queries/houseTierQueries';

/**
 * Possible outcomes of the subscription gate check.
 *
 * - allowed              — user may access the main app
 * - subscription_required — operator's subscription has lapsed
 * - grace_period         — guest's operator lapsed but grace window is open
 * - grace_expired        — guest's operator lapsed and grace window has closed
 * - loading              — house data not yet available; caller should suspend
 */
export type GateStatus =
  'allowed' | 'subscription_required' | 'grace_period' | 'grace_expired' | 'loading';

export type GateResult =
  | { status: 'allowed' }
  // moneyStaff: the caller is the lapsed house's owner or manager (claims plus
  // myHouseTiers), so they may still refund and answer payment disputes (OD-3).
  | { status: 'subscription_required'; moneyStaff?: true }
  | { status: 'grace_period'; endsAt: Date }
  | { status: 'grace_expired' }
  | { status: 'loading' };

/**
 * Kill-switch hook — reads `paywall/config` from Firestore.
 *
 * If `enabled` is explicitly `false` the paywall is bypassed globally.
 * On fetch failure or missing document the switch defaults to `true`
 * (fail-closed: paywall stays on).
 *
 * Returns `{ killSwitchEnabled: boolean; isLoading: boolean }`.
 */
export function usePaywallKillSwitch(): {
  killSwitchEnabled: boolean;
  isLoading: boolean;
} {
  const { data, isLoading } = useQuery({
    queryKey: ['paywall', 'config'],
    queryFn: async () => {
      try {
        const doc = await getDoc(paywallConfigRef);
        if (!doc.exists()) {
          return { enabled: true };
        }
        const raw = doc.data();
        // Default to true (fail closed) if field absent or not boolean
        const enabled = typeof raw?.enabled === 'boolean' ? raw.enabled : true;
        return { enabled };
      } catch (error) {
        logException(error);
        // Fail closed — paywall remains active on error
        return { enabled: true };
      }
    },
    staleTime: 5 * 60 * 1000, // 5 minutes — low churn config doc
    retry: false, // We already handle errors above; no retry loop needed
  });

  return {
    killSwitchEnabled: data?.enabled ?? true,
    isLoading,
  };
}

/**
 * Owner decision OD-3: "A lapsed operator should still be able to refund and
 * answer disputes." True when the gate blocks the app for an owner or manager
 * of the selected house, who may still open the Payment Dashboard (refunds and
 * payment-dispute evidence) and nothing else behind the paywall.
 */
export function canReachMoneyScreens(gate: GateResult): boolean {
  return gate.status === 'subscription_required' && gate.moneyStaff === true;
}

/**
 * Whether the house's subscription has lapsed past any grace window: the
 * paywall's terminal state. A screen reachable outside the gate (a root modal)
 * uses it to keep to what OD-3 allows there.
 */
export function isHouseLapsed(house: { subscriptionStatus?: string; guestGraceEndsAt?: unknown }): boolean {
  return evaluateHouseAccess(house).kind === 'lapsed';
}

type HouseRole = 'guest' | 'admin' | 'superAdmin' | undefined;

/** The caller's roles by house, from the ID token's claims (never the users doc). */
function rolesFromToken(token: unknown): Record<string, HouseRole> {
  const claims = (token as { claims?: unknown } | null | undefined)?.claims;
  if (!claims || typeof claims !== 'object') return {};
  return getRolesFromClaims(claims as Parameters<typeof getRolesFromClaims>[0]) as Record<
    string,
    HouseRole
  >;
}

const isStaffRole = (role: HouseRole) => role === 'admin' || role === 'superAdmin';

type HouseAccess =
  { kind: 'allowed' } | { kind: 'pending' } | { kind: 'grace'; endsAt: Date } | { kind: 'lapsed' };

/**
 * Client-side mirror of the server entitlement ladder
 * (functions/src/util/entitlement.ts).
 *
 * An absent status reads as 'pending', not 'allowed'. It used to read as
 * allowed on the grounds that the client could forge the field anyway, so the
 * gate was pure UX; that is no longer true — 65cd95a locked
 * users/{userId}.subscriptionMetadata and ccd2924 locked
 * houses/{houseId}.subscriptionStatus, both server-owned now. With the forgery
 * vector closed, leniency only bought a window where the app looked unlocked
 * while every gated callable rejected with absent_status.
 *
 * 'pending' resolves to a spinner rather than a paywall: a freshly created
 * house has no status until setHouseSubscriptionStatusOnCreate stamps it, and
 * showing a brand-new operator a paywall mid-signup would be worse than a
 * brief wait. Anything OTHER than absent still evaluates strictly.
 */
function evaluateHouseAccess(house: {
  subscriptionStatus?: string;
  guestGraceEndsAt?: unknown;
}): HouseAccess {
  const status = house.subscriptionStatus;

  if (!status) {
    return { kind: 'pending' };
  }

  if (status === 'active' || status === 'trialing') {
    return { kind: 'allowed' };
  }

  // Lapsed statuses: canceled, past_due, unpaid
  const endsAt = toDateSafe(house.guestGraceEndsAt);
  if (endsAt && endsAt > new Date()) {
    return { kind: 'grace', endsAt };
  }

  return { kind: 'lapsed' };
}

/**
 * Evaluates whether the current user should be shown the full app or a
 * subscription-blocked screen.
 *
 * Reads from already-loaded Redux / React Query state only — no extra
 * Firestore fetches beyond the kill-switch config doc.
 *
 * Logic:
 *   anonymous / potentialSuperAdmin           → allowed (short-circuit)
 *   kill switch disabled                       → allowed
 *   admin | superAdmin: house active/trialing  → allowed
 *                       lapsed + grace open   → grace_period
 *                       lapsed                → subscription_required
 *   guest: house not loaded                    → loading
 *          active | trialing | '' | undefined  → allowed
 *          lapsed + grace window open          → grace_period (with endsAt)
 *          lapsed + grace expired              → grace_expired
 */
export function useSubscriptionGate(): GateResult {
  const user = useAppSelector((s) => s.user.user) as Partial<User> | null;
  const anonymous = useAppSelector((s) => s.user.anonymous);
  const token = useAppSelector((s) => s.user.token);
  const { house, isLoading: houseLoading } = useSelectedHouse();
  const { killSwitchEnabled, isLoading: killSwitchLoading } = usePaywallKillSwitch();

  // Roles come from the ID token's claims. The users doc's role flags are
  // writable by their owner, so they only pick a branch when the token holds
  // no role for this house yet (XL-12, XL-18).
  const roles = rolesFromToken(token);
  const claimRole = house?.id ? roles[house.id] : undefined;
  const lapsed = !!house && evaluateHouseAccess(house).kind === 'lapsed';
  const moneyAccess = useHouseMoneyAccess(house?.id ?? '', lapsed && isStaffRole(claimRole));

  // Anonymous sessions (pre-auth state) are always allowed. Firebase Auth and
  // the sign-in thunks say so, never the users doc: its owner can write
  // isAnonymous there (XL-12).
  if (anonymous || auth.currentUser?.isAnonymous === true) {
    return { status: 'allowed' };
  }

  // potentialSuperAdmin — mid-onboarding, no house exists yet, so there is
  // nothing to gate on. Scoped to `!orgSetupCompleted`: the flag is set at
  // signup by both funnels and is never cleared, so an unscoped check matched
  // every operator forever and made the gate below unreachable. Both flags
  // are on the users doc, so an account the token already makes staff of a
  // house is never let through this way (XL-12).
  if (
    user?.potentialSuperAdmin &&
    !user?.orgSetupCompleted &&
    !Object.values(roles).some(isStaffRole)
  ) {
    return { status: 'allowed' };
  }

  // Kill switch loading — show spinner while the config doc is fetched.
  // Using 'loading' here is fail-closed: access is never granted before
  // the kill-switch check completes. The 5-min staleTime means this only
  // blocks on the very first cold start; subsequent opens resolve instantly.
  if (killSwitchLoading) {
    return { status: 'loading' };
  }

  // Kill switch explicitly disabled — bypass all subscription checks
  if (!killSwitchEnabled) {
    return { status: 'allowed' };
  }

  // --- Operator and guest gates ---
  //
  // Both read the SAME house fields, because those are the fields the Stripe
  // webhook actually writes (houses/*.subscriptionStatus and guestGraceEndsAt,
  // via updateHouseSubscriptionStatus). The operator branch used to read
  // user.subscriptionMetadata.status, which no webhook ever updates, so an
  // operator's status was frozen at whatever checkout wrote.
  //
  // They differ only in the terminal screen: an operator can fix billing, so
  // they get subscription_required (which deep-links to the portal); a guest
  // cannot, so they get grace_expired.
  const isOperator = claimRole ? isStaffRole(claimRole) : !!(user?.isAdmin || user?.isSuperAdmin);
  const isGuest = claimRole ? claimRole === 'guest' : !!user?.isGuest;

  if (isOperator || isGuest) {
    if (houseLoading) {
      return { status: 'loading' };
    }

    // No house loaded yet after houseLoading=false — treat as loading
    // (can happen on first render before selectedHouseId is set)
    if (!house) {
      return { status: 'loading' };
    }

    const access = evaluateHouseAccess(house);
    if (access.kind === 'allowed') {
      return { status: 'allowed' };
    }
    // Status not stamped yet (new house). Fail closed as 'loading' so the app
    // is not shown as unlocked while the server would reject with
    // absent_status — but without flashing a paywall at a new operator.
    if (access.kind === 'pending') {
      return { status: 'loading' };
    }
    if (access.kind === 'grace') {
      return { status: 'grace_period', endsAt: access.endsAt };
    }
    if (!isOperator) return { status: 'grace_expired' };
    return moneyAccess === 'yes'
      ? { status: 'subscription_required', moneyStaff: true }
      : { status: 'subscription_required' };
  }

  // User record loaded but no role flags set — loading / transitional state
  return { status: 'loading' };
}
