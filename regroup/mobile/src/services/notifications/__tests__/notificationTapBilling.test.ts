/**
 * A tap on one of the operator's subscription pushes (`webBilling`) opens the
 * billing page on the web, the paywall's link-out, for the account that owns a
 * subscription only, and never navigates or switches house.
 */
jest.mock('../../../util/simple-debug-logger', () => ({ logDebug: jest.fn() }));

const mockNav = {
  isReady: jest.fn(() => true),
  getRootState: jest.fn(() => ({ index: 0, routes: [{ name: 'main' }] })),
  navigate: jest.fn(),
};
// A getter: the factory runs before mockNav is initialised (hoisted imports).
jest.mock('../../../navigation/improved-navigation-service', () => ({
  navigationRef: {
    get current() {
      return mockNav;
    },
  },
}));

import { Routes } from '../../../navigation/types';
import {
  openNotificationScreen,
  tapAction,
  type TapClaims,
  type TapEnv,
  type TapUser,
} from '../notificationTap';

const operator: TapUser = {
  isSuperAdmin: true,
  isAdmin: true,
  subscriptionMetadata: { subscriptionId: 'sub_1' },
};
const manager: TapUser = { isAdmin: true };
const resident: TapUser = { isGuest: true, houseId: 'hA' };

// The operator owns hA and hB; the manager staffs hA only.
const operatorClaims: TapClaims = { superAdmin: { hA: true, hB: true }, admin: {}, guest: {} };
const managerClaims: TapClaims = { superAdmin: {}, admin: { hA: true }, guest: {} };
const residentClaims: TapClaims = { superAdmin: {}, admin: {}, guest: { hA: true } };

function makeEnv(user: TapUser | null, claims: TapClaims | null, opens = true) {
  const calls: string[] = [];
  const env: TapEnv = {
    getUser: () => user,
    getClaims: () => claims,
    selectHouse: jest.fn((houseId: string) => {
      calls.push(`select:${houseId}`);
    }),
    openBilling: jest.fn(async () => {
      calls.push('billing');
      return opens;
    }),
  };
  mockNav.navigate.mockImplementation((route: string) => {
    calls.push(`navigate:${route}`);
  });
  return { env, calls };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockNav.isReady.mockReturnValue(true);
  mockNav.getRootState.mockReturnValue({ index: 0, routes: [{ name: 'main' }] });
});


describe('tapAction: web billing (subscription pushes)', () => {
  it('opens billing for the account that owns a subscription', () => {
    expect(tapAction({ screen: 'webBilling' }, operator, operatorClaims)).toEqual({
      kind: 'webBilling',
    });
    // An operator still in setup owns the subscription before any house claim.
    const settingUp: TapUser = {
      potentialSuperAdmin: true,
      subscriptionMetadata: { subscriptionId: 'sub_2' },
    };
    expect(tapAction({ screen: 'webBilling' }, settingUp, null)).toEqual({ kind: 'webBilling' });
  });

  it('opens nothing for staff or residents with no subscription of their own, or signed out', () => {
    expect(tapAction({ screen: 'webBilling' }, manager, managerClaims)).toBeNull();
    expect(tapAction({ screen: 'webBilling' }, resident, residentClaims)).toBeNull();
    expect(
      tapAction(
        { screen: 'webBilling' },
        { ...manager, subscriptionMetadata: { subscriptionId: '' } },
        managerClaims,
      ),
    ).toBeNull();
    expect(
      tapAction({ screen: 'webBilling' }, { ...operator, isAnonymous: true }, operatorClaims),
    ).toBeNull();
    expect(tapAction({ screen: 'webBilling' }, null, null)).toBeNull();
  });

  it('ignores a house on a billing push', () => {
    expect(tapAction({ screen: 'webBilling', houseId: 'hZ' }, operator, operatorClaims)).toEqual({
      kind: 'webBilling',
    });
  });
});


describe('openNotificationScreen: web billing', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('opens the billing link-out for the subscription owner, once signed in, without navigating', async () => {
    mockNav.getRootState.mockReturnValue({ index: 0, routes: [{ name: Routes.PriorAuth }] });
    const { env, calls } = makeEnv(operator, operatorClaims);
    const opened = openNotificationScreen({ screen: 'webBilling' }, env);
    await jest.advanceTimersByTimeAsync(500);
    expect(env.openBilling).not.toHaveBeenCalled();

    mockNav.getRootState.mockReturnValue({ index: 0, routes: [{ name: Routes.Main }] });
    await jest.advanceTimersByTimeAsync(300);

    await expect(opened).resolves.toBe(true);
    expect(calls).toEqual(['billing']);
  });

  it('resolves false when the browser does not open', async () => {
    const { env, calls } = makeEnv(operator, operatorClaims, false);
    const opened = openNotificationScreen({ screen: 'webBilling' }, env);
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(false);
    expect(calls).toEqual(['billing']);
  });

  it('opens nothing for an account that owns no subscription', async () => {
    const { env, calls } = makeEnv(manager, managerClaims);
    const opened = openNotificationScreen({ screen: 'webBilling' }, env);
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(false);
    expect(calls).toEqual([]);
  });
});
