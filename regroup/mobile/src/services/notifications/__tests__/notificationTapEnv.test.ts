/**
 * What a notification tap reads and does in the app: the user, claims and
 * selected house from the store when it opens, the house switcher's own
 * action, and the billing link-out the paywall uses.
 */
const mockOpenWebBilling = jest.fn(async (_page: string) => true);
jest.mock('../../webBilling', () => ({
  openWebBilling: (page: string) => mockOpenWebBilling(page),
}));

import { selectHouseById } from '../../../state/slices/housesSlice';
import { notificationTapEnv, type TapStateSnapshot } from '../notificationTapEnv';

beforeEach(() => jest.clearAllMocks());

describe('notificationTapEnv', () => {
  it('reads the user, the claims and the selected house each time it is asked', () => {
    let snapshot: TapStateSnapshot = {
      user: { isAdmin: true },
      token: { claims: { superAdmin: {}, admin: { hA: true }, guest: {} } },
      selectedHouseId: 'hA',
    };
    const env = notificationTapEnv(() => snapshot, jest.fn());

    expect(env.getUser()).toEqual({ isAdmin: true });
    expect(env.getClaims()).toEqual({ superAdmin: {}, admin: { hA: true }, guest: {} });
    expect(env.getSelectedHouseId()).toBe('hA');

    snapshot = { user: null, token: null, selectedHouseId: null };
    expect(env.getUser()).toBeNull();
    expect(env.getClaims()).toBeNull();
    expect(env.getSelectedHouseId()).toBeNull();
  });

  it('switches house with the house switcher’s own action (selectHouseById)', () => {
    const dispatch = jest.fn();
    const env = notificationTapEnv(
      () => ({ user: null, token: null, selectedHouseId: null }),
      dispatch,
    );

    env.selectHouse('hB');

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(selectHouseById('hB'));
  });

  it('opens the my-account billing page, as the paywall does', () => {
    const env = notificationTapEnv(
      () => ({ user: null, token: null, selectedHouseId: null }),
      jest.fn(),
    );

    env.openBilling();

    expect(mockOpenWebBilling).toHaveBeenCalledWith('my-account');
  });
});
