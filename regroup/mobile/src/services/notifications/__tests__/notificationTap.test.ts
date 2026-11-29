/**
 * Where a tap on a push or reminder opens the app (S9a), and who may open it.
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
  tapDestination,
  tapScreenOf,
  type TapEnv,
  type TapUser,
} from '../notificationTap';

// Taps that name no house: only the user decides (the claims, the selection
// and the switch are for taps that name one; notificationTapHouse.test.ts).
const envFor = (getUser: TapEnv['getUser']): TapEnv => ({
  getUser,
  getClaims: () => null,
  getSelectedHouseId: () => null,
  selectHouse: jest.fn(),
  openBilling: jest.fn(),
});

const resident: TapUser = { isGuest: true, isAdmin: false, isSuperAdmin: false, isAnonymous: false };
const manager: TapUser = { isGuest: false, isAdmin: true, isSuperAdmin: false, isAnonymous: false };
const owner: TapUser = { isGuest: false, isAdmin: false, isSuperAdmin: true, isAnonymous: false };

beforeEach(() => {
  jest.clearAllMocks();
  mockNav.isReady.mockReturnValue(true);
  mockNav.getRootState.mockReturnValue({ index: 0, routes: [{ name: 'main' }] });
});

describe('tapScreenOf', () => {
  it('reads an allowed screen from the message data', () => {
    expect(tapScreenOf({ screen: 'residentPayment', guestId: 'g1' })).toBe('residentPayment');
    expect(tapScreenOf({ screen: 'paymentDashboard', houseId: 'h1' })).toBe('paymentDashboard');
  });

  it('ignores a screen not on the list, a non-string and data that is not an object', () => {
    expect(tapScreenOf({ screen: 'deleteAccount' })).toBeNull();
    expect(tapScreenOf({ screen: 3 })).toBeNull();
    expect(tapScreenOf({})).toBeNull();
    expect(tapScreenOf(undefined)).toBeNull();
    expect(tapScreenOf('residentPayment')).toBeNull();
  });
});

describe('tapDestination', () => {
  it('opens the resident screens for a resident only', () => {
    expect(tapDestination('residentPayment', resident)).toBe(Routes.ResidentPayment);
    expect(tapDestination('paymentHistory', resident)).toBe(Routes.PaymentHistory);
    expect(tapDestination('residentPayment', manager)).toBeNull();
  });

  it('opens the staff screens for staff only', () => {
    expect(tapDestination('paymentDashboard', manager)).toBe(Routes.PaymentDashboard);
    expect(tapDestination('houseDisputes', owner)).toBe(Routes.HouseDisputes);
    expect(tapDestination('applicationList', manager)).toBe(Routes.ApplicationList);
    expect(tapDestination('paymentDashboard', resident)).toBeNull();
  });

  it('opens Stripe settings for an owner, the payment dashboard for a manager', () => {
    expect(tapDestination('stripeSettings', owner)).toBe(Routes.StripeSettings);
    expect(tapDestination('stripeSettings', manager)).toBe(Routes.PaymentDashboard);
  });

  it('opens nothing signed out or anonymous', () => {
    expect(tapDestination('residentPayment', null)).toBeNull();
    expect(tapDestination('residentPayment', { ...resident, isAnonymous: true })).toBeNull();
  });
});

describe('openNotificationScreen', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('opens the screen once the signed-in navigator is showing', async () => {
    const opened = openNotificationScreen({ screen: 'residentPayment' }, envFor(() => resident));
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(true);
    expect(mockNav.navigate).toHaveBeenCalledWith(Routes.ResidentPayment);
  });

  it('waits while the navigator is not ready or still on the sign-in screens', async () => {
    mockNav.isReady.mockReturnValue(false);
    const opened = openNotificationScreen({ screen: 'paymentDashboard' }, envFor(() => manager));
    await jest.advanceTimersByTimeAsync(500);
    mockNav.isReady.mockReturnValue(true);
    mockNav.getRootState.mockReturnValue({ index: 0, routes: [{ name: Routes.PriorAuth }] });
    await jest.advanceTimersByTimeAsync(500);
    expect(mockNav.navigate).not.toHaveBeenCalled();

    mockNav.getRootState.mockReturnValue({ index: 0, routes: [{ name: Routes.Main }] });
    await jest.advanceTimersByTimeAsync(300);

    await expect(opened).resolves.toBe(true);
    expect(mockNav.navigate).toHaveBeenCalledWith(Routes.PaymentDashboard);
  });

  it('decides the role when it opens, from the user at that time', async () => {
    mockNav.isReady.mockReturnValue(false);
    let user: TapUser | null = null;
    const opened = openNotificationScreen({ screen: 'residentPayment' }, envFor(() => user));
    user = resident;
    mockNav.isReady.mockReturnValue(true);
    await jest.advanceTimersByTimeAsync(300);

    await expect(opened).resolves.toBe(true);
  });

  it('stays on the start screen for the wrong role', async () => {
    const opened = openNotificationScreen({ screen: 'paymentDashboard' }, envFor(() => resident));
    await jest.advanceTimersByTimeAsync(0);

    await expect(opened).resolves.toBe(false);
    expect(mockNav.navigate).not.toHaveBeenCalled();
  });

  it('gives up after ten seconds if the app never reaches a signed-in screen', async () => {
    mockNav.isReady.mockReturnValue(false);
    const opened = openNotificationScreen({ screen: 'residentPayment' }, envFor(() => resident));
    await jest.advanceTimersByTimeAsync(10_500);

    await expect(opened).resolves.toBe(false);
    expect(mockNav.navigate).not.toHaveBeenCalled();
  });
});

// The server's PushScreen (regroup/functions src/util/pushTarget.ts) and the
// app's TAP_SCREENS must name the same screens: one the app lacks opens
// nothing, silently. Both are read as text (the packages share no code).
describe('the tap screens match the server push targets', () => {
  const fs = require('fs') as typeof import('fs');
  const path = require('path') as typeof import('path');
  const read = (rel: string) => fs.readFileSync(path.join(__dirname, rel), 'utf8');

  it('lists the same screens on both sides', () => {
    const serverBlock = read('../../../../../functions/src/util/pushTarget.ts').match(
      /export type PushScreen =([^;]+);/,
    )?.[1];
    const appBlock = read('../notificationTap.ts').match(
      /const TAP_SCREENS = \{([\s\S]*?)\} as const;/,
    )?.[1];
    const serverScreens = [...(serverBlock ?? '').matchAll(/"(\w+)"/g)].map((m) => m[1]).sort();
    const appScreens = [...(appBlock ?? '').matchAll(/^\s*(\w+): \{/gm)].map((m) => m[1]).sort();

    expect(serverScreens.length).toBeGreaterThan(0);
    expect(appScreens).toEqual(serverScreens);
    for (const screen of serverScreens) expect(tapScreenOf({ screen })).toBe(screen);
  });
});
