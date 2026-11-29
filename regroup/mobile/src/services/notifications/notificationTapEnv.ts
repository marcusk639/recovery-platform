/**
 * notificationTapEnv.ts
 *
 * What a notification tap reads and does in the app (notificationTap.ts
 * TapEnv), for Splash. Each read is made when the tap opens, from `read`
 * (Splash's latest store values), so the decision uses the account, claims and
 * selected house of that moment.
 *
 * - The house switch is the house switcher's own action, `selectHouseById`
 *   (screens/HousesOverview), so everything that follows the selected house
 *   (useSelectedHouse, the house queries, the role guards) reacts as when the
 *   user switches by hand.
 * - Billing is the paywall's link-out, `openWebBilling('my-account')`
 *   (SubscriptionRequiredScreen).
 */
import { selectHouseById } from '../../state/slices/housesSlice';
import { openWebBilling } from '../webBilling';
import type { TapClaims, TapEnv, TapUser } from './notificationTap';

export interface TapStateSnapshot {
  user: TapUser | null | undefined;
  /** state.user.token: the ID token result, whose claims hold the house roles. */
  token: { claims?: TapClaims | null } | null | undefined;
  selectedHouseId: string | null | undefined;
}

export function notificationTapEnv(
  read: () => TapStateSnapshot,
  dispatch: (action: ReturnType<typeof selectHouseById>) => unknown,
): TapEnv {
  return {
    getUser: () => read().user ?? null,
    getClaims: () => read().token?.claims ?? null,
    getSelectedHouseId: () => read().selectedHouseId ?? null,
    selectHouse: (houseId) => {
      dispatch(selectHouseById(houseId));
    },
    openBilling: () => {
      // It never rejects: a browser that won't open is an alert and a log.
      openWebBilling('my-account');
    },
  };
}
