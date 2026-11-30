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
  it('reads the user and the claims each time it is asked', () => {
    let snapshot: TapStateSnapshot = {
      user: { isAdmin: true },
      token: { claims: { superAdmin: {}, admin: { hA: true }, guest: {} } },
    };
    const env = notificationTapEnv(() => snapshot, jest.fn());

    expect(env.getUser()).toEqual({ isAdmin: true });
    expect(env.getClaims()).toEqual({ superAdmin: {}, admin: { hA: true }, guest: {} });

    snapshot = { user: null, token: null };
    expect(env.getUser()).toBeNull();
    expect(env.getClaims()).toBeNull();
  });

  it('switches house with the house switcher’s own action (selectHouseById)', () => {
    const dispatch = jest.fn();
    const env = notificationTapEnv(() => ({ user: null, token: null }), dispatch);

    env.selectHouse('hB');

    expect(dispatch).toHaveBeenCalledTimes(1);
    expect(dispatch).toHaveBeenCalledWith(selectHouseById('hB'));
  });

  it('opens the my-account billing page, as the paywall does, and passes on whether it opened', async () => {
    const env = notificationTapEnv(() => ({ user: null, token: null }), jest.fn());

    await expect(env.openBilling()).resolves.toBe(true);
    expect(mockOpenWebBilling).toHaveBeenCalledWith('my-account');

    mockOpenWebBilling.mockResolvedValueOnce(false);
    await expect(env.openBilling()).resolves.toBe(false);
  });
});
