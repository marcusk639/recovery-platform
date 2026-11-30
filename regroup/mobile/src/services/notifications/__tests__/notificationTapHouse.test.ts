/**
 * A tap names a house (the push's `houseId`): the app opens the screen for
 * that house, switching the selected house first, and only when the account's
 * claims give it the screen's role in that house. Web billing taps:
 * notificationTapBilling.test.ts.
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
  tapTargetOf,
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

describe('tapTargetOf', () => {
  it('reads the screen and the house from the message data', () => {
    expect(tapTargetOf({ screen: 'paymentDashboard', houseId: 'hB' })).toEqual({
      screen: 'paymentDashboard',
      houseId: 'hB',
    });
    expect(tapTargetOf({ screen: 'webBilling' })).toEqual({ screen: 'webBilling' });
  });

  it('drops a house that is not a non-empty string, and data with no allowed screen', () => {
    expect(tapTargetOf({ screen: 'paymentDashboard', houseId: '' })).toEqual({
      screen: 'paymentDashboard',
    });
    expect(tapTargetOf({ screen: 'paymentDashboard', houseId: 7 })).toEqual({
      screen: 'paymentDashboard',
    });
    expect(tapTargetOf({ screen: 'nope', houseId: 'hA' })).toBeNull();
    expect(tapTargetOf(null)).toBeNull();
  });
});

describe('tapAction: a push that names a house', () => {
  it('opens a staff screen in that house for an account whose claims staff it', () => {
    expect(
      tapAction({ screen: 'paymentDashboard', houseId: 'hB' }, operator, operatorClaims),
    ).toEqual({
      kind: 'route',
      route: Routes.PaymentDashboard,
      houseId: 'hB',
    });
    expect(tapAction({ screen: 'houseDisputes', houseId: 'hA' }, manager, managerClaims)).toEqual({
      kind: 'route',
      route: Routes.HouseDisputes,
      houseId: 'hA',
    });
  });

  it('opens nothing for a house the account does not staff, whatever its other houses', () => {
    // The manager is staff (isAdmin), but not in hB.
    expect(
      tapAction({ screen: 'paymentDashboard', houseId: 'hB' }, manager, managerClaims),
    ).toBeNull();
    expect(
      tapAction({ screen: 'applicationList', houseId: 'hZ' }, operator, operatorClaims),
    ).toBeNull();
  });

  it("opens Stripe settings for the house's owner, the dashboard for its manager", () => {
    expect(
      tapAction({ screen: 'stripeSettings', houseId: 'hA' }, operator, operatorClaims),
    ).toEqual({
      kind: 'route',
      route: Routes.StripeSettings,
      houseId: 'hA',
    });
    expect(tapAction({ screen: 'stripeSettings', houseId: 'hA' }, manager, managerClaims)).toEqual({
      kind: 'route',
      route: Routes.PaymentDashboard,
      houseId: 'hA',
    });
    // An owner elsewhere who is only a manager here gets the dashboard.
    const mixed: TapClaims = { superAdmin: { hB: true }, admin: { hA: true }, guest: {} };
    expect(tapAction({ screen: 'stripeSettings', houseId: 'hA' }, operator, mixed)).toEqual({
      kind: 'route',
      route: Routes.PaymentDashboard,
      houseId: 'hA',
    });
  });

  it("opens a resident screen only in the resident's own house", () => {
    expect(
      tapAction({ screen: 'paymentHistory', houseId: 'hA' }, resident, residentClaims),
    ).toEqual({
      kind: 'route',
      route: Routes.PaymentHistory,
      houseId: 'hA',
    });
    // A guest claim the token still carries for another house is not enough.
    const stale: TapClaims = { superAdmin: {}, admin: {}, guest: { hA: true, hOld: true } };
    expect(tapAction({ screen: 'residentPayment', houseId: 'hOld' }, resident, stale)).toBeNull();
    // Staff of the house are not its resident.
    expect(
      tapAction({ screen: 'residentPayment', houseId: 'hA' }, operator, operatorClaims),
    ).toBeNull();
  });

  it('opens a resident screen for a resident manager, who holds both claims there', () => {
    const both: TapClaims = { superAdmin: {}, admin: { hA: true }, guest: { hA: true } };
    const residentManager: TapUser = { isGuest: true, isAdmin: true, houseId: 'hA' };
    expect(tapAction({ screen: 'residentPayment', houseId: 'hA' }, residentManager, both)).toEqual({
      kind: 'route',
      route: Routes.ResidentPayment,
      houseId: 'hA',
    });
  });

  it('opens nothing with no claims, a claim that is not true, or a prototype key', () => {
    expect(tapAction({ screen: 'paymentDashboard', houseId: 'hA' }, operator, null)).toBeNull();
    const notTrue = { superAdmin: { hA: 'yes' }, admin: {}, guest: {} } as unknown as TapClaims;
    expect(tapAction({ screen: 'paymentDashboard', houseId: 'hA' }, operator, notTrue)).toBeNull();
    expect(
      tapAction({ screen: 'paymentDashboard', houseId: 'constructor' }, operator, operatorClaims),
    ).toBeNull();
  });

  it('reads the legacy array claim shape too', () => {
    const legacy = { superAdmin: ['hA'], admin: [], guest: [] } as unknown as TapClaims;
    expect(tapAction({ screen: 'paymentDashboard', houseId: 'hA' }, operator, legacy)).toEqual({
      kind: 'route',
      route: Routes.PaymentDashboard,
      houseId: 'hA',
    });
  });

  it('opens nothing signed out or anonymous', () => {
    expect(
      tapAction({ screen: 'paymentDashboard', houseId: 'hA' }, null, operatorClaims),
    ).toBeNull();
    expect(
      tapAction(
        { screen: 'paymentDashboard', houseId: 'hA' },
        { ...operator, isAnonymous: true },
        operatorClaims,
      ),
    ).toBeNull();
  });
});

describe('tapAction: a push that names no house', () => {
  it('keeps the account-wide check for the selected house (the rent reminder)', () => {
    expect(tapAction({ screen: 'residentPayment' }, resident, residentClaims)).toEqual({
      kind: 'route',
      route: Routes.ResidentPayment,
    });
    expect(tapAction({ screen: 'paymentDashboard' }, resident, residentClaims)).toBeNull();
  });
});

describe('openNotificationScreen: switching house', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("switches to the push's house before it opens the screen", async () => {
    const { env, calls } = makeEnv(operator, operatorClaims);
    const opened = openNotificationScreen({ screen: 'paymentDashboard', houseId: 'hB' }, env);
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(true);
    expect(calls).toEqual(['select:hB', `navigate:${Routes.PaymentDashboard}`]);
  });

  it('selects the house on every house-scoped open: the switch is idempotent, and a selection read a tick earlier can be stale', async () => {
    const { env, calls } = makeEnv(operator, operatorClaims);
    const opened = openNotificationScreen({ screen: 'houseDisputes', houseId: 'hB' }, env);
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(true);
    expect(calls).toEqual(['select:hB', `navigate:${Routes.HouseDisputes}`]);
  });

  it('selects no house for a tap that names none (the rent reminder)', async () => {
    const { env, calls } = makeEnv(resident, residentClaims);
    const opened = openNotificationScreen({ screen: 'residentPayment' }, env);
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(true);
    expect(calls).toEqual([`navigate:${Routes.ResidentPayment}`]);
  });

  it('neither switches nor opens for a house the account has no role in', async () => {
    const { env, calls } = makeEnv(manager, managerClaims);
    const opened = openNotificationScreen({ screen: 'paymentDashboard', houseId: 'hB' }, env);
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(false);
    expect(calls).toEqual([]);
    expect(env.selectHouse).not.toHaveBeenCalled();
  });

  it('decides from the claims when it opens, after the navigator shows', async () => {
    mockNav.isReady.mockReturnValue(false);
    let claims: TapClaims | null = null;
    const { env, calls } = makeEnv(operator, null);
    env.getClaims = () => claims;
    const opened = openNotificationScreen({ screen: 'paymentDashboard', houseId: 'hB' }, env);
    claims = operatorClaims;
    mockNav.isReady.mockReturnValue(true);
    await jest.advanceTimersByTimeAsync(300);

    await expect(opened).resolves.toBe(true);
    expect(calls).toEqual(['select:hB', `navigate:${Routes.PaymentDashboard}`]);
  });
});
