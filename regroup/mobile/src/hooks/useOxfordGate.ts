import { useAppSelector } from '../state/store';
import { useSelectedHouse } from './useSelectedHouse';

/**
 * Gate for Oxford-House feature access.
 *
 * Oxford governance tools are subscription-gated. Screens that render
 * Oxford-specific UI MUST check this gate so deep-links and stale
 * navigation state can not bypass the subscription check.
 *
 * Returns `{ allowed: boolean }`. If `allowed === false`, the screen should
 * render an early-return (e.g., an empty state or an upgrade prompt) and
 * avoid fetching / rendering Oxford data.
 *
 * Gating criteria:
 *   1. A house is selected and its `houseType === 'oxford'`, and
 *   2. the house's plan is active or trialing (houseOxfordActive, the same test
 *      as the rules, owner decision OD-1a), or the viewer is the operator whose
 *      own subscriptionMetadata has `oxfordEnabled === true`.
 * Only the operator's user doc carries oxfordEnabled, so the house test is what
 * lets residents and peer-leader officers in.
 */
export function useOxfordGate(): { allowed: boolean; houseId: string } {
  const { house } = useSelectedHouse();
  const oxfordEnabled = useAppSelector(
    s => s.user.user?.subscriptionMetadata?.oxfordEnabled ?? false,
  );
  const allowed =
    !!house && house.houseType === 'oxford' && (oxfordEnabled || houseOxfordActive(house));
  return { allowed, houseId: house?.id ?? '' };
}

/** An Oxford house on an active or trialing plan: the rules' Oxford gate (OD-1a). */
export function houseOxfordActive(
  house: { houseType?: string; subscriptionStatus?: string } | null | undefined,
): boolean {
  return (
    house?.houseType === 'oxford' &&
    (house.subscriptionStatus === 'active' || house.subscriptionStatus === 'trialing')
  );
}
