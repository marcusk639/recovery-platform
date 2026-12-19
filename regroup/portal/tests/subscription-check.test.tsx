import { render, screen } from '@testing-library/react';
import { beforeEach, expect, vi } from 'vitest';

vi.mock('@mobile/navigation/types', () => ({
  Routes: new Proxy({}, { get: (_target, key) => `route-${String(key)}` }),
}));
vi.mock('@mobile/navigation/service', () => ({ navigationRef: { current: null } }));
vi.mock('@mobile/config/env', () => ({ webBaseUrl: () => 'https://web.example' }));
vi.mock('@mobile/components/subscription/GracePeriodBanner', () => ({
  default: () => <p>grace banner</p>,
}));
const gate = vi.hoisted(() => ({ current: { status: 'allowed' } as Record<string, unknown> }));
// The phone's gate, as mobile's useSubscriptionGate.ts defines canReachMoneyScreens.
vi.mock('@mobile/hooks/useSubscriptionGate', () => ({
  useSubscriptionGate: () => gate.current,
  canReachMoneyScreens: (g: { status: string; moneyStaff?: boolean }) =>
    g.status === 'subscription_required' && g.moneyStaff === true,
}));

// The portal's role answer (claims, plus myHouseTiers for an admin claim).
const access = vi.hoisted(() => ({ view: 'limited' as 'full' | 'limited' | 'checking' }));
vi.mock('../src/app/useHouseAccess', () => ({ useHouseAccess: () => ({ view: access.view }) }));

import { SubscriptionCheck } from '../src/app/SubscriptionCheck';

const PAYMENTS = 'route-PaymentDashboard';
let setParams: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setParams = vi.fn();
  gate.current = { status: 'allowed' };
  access.view = 'limited';
});

const check = (routeName: string, routeParams?: object) =>
  render(
    <SubscriptionCheck
      houseId="h1"
      routeName={routeName}
      routeParams={routeParams}
      navigation={{ setParams }}
      lapsedView={<p>payments only</p>}
    >
      <p>whole house</p>
    </SubscriptionCheck>,
  );

test('an active house shows the house', () => {
  check(PAYMENTS);
  expect(screen.getByText('whole house')).toBeTruthy();
  expect(setParams).not.toHaveBeenCalled();
});

test("a lapsed house's owner or manager gets the Payment Dashboard alone, in lapsed mode", () => {
  gate.current = { status: 'subscription_required', moneyStaff: true };
  check(PAYMENTS, { houseId: 'h1', lapsed: true });
  expect(screen.getByText('payments only')).toBeTruthy();
  expect(screen.getByTestId('lapsed-payments-banner')).toBeTruthy();
  expect(screen.queryByText('whole house')).toBeNull();
  expect(screen.queryByTestId('subscription-required-screen')).toBeNull();
});

test('opened by URL without lapsed mode, the dashboard waits until the portal sets it', () => {
  gate.current = { status: 'subscription_required', moneyStaff: true };
  // A URL's query arrives as a string, which mobile's `=== true` doesn't accept.
  check(PAYMENTS, { houseId: 'h1', lapsed: 'true' });
  expect(setParams).toHaveBeenCalledWith({ lapsed: true });
  expect(screen.queryByText('payments only')).toBeNull();
  expect(screen.queryByText('whole house')).toBeNull();
});

test('every other page of a lapsed house stays behind the paywall, with a link to refunds', () => {
  gate.current = { status: 'subscription_required', moneyStaff: true };
  check('route-HouseSummary', { houseId: 'h1' });
  expect(screen.getByTestId('subscription-required-screen')).toBeTruthy();
  expect(screen.queryByText('whole house')).toBeNull();
  const link = screen.getByRole('link', { name: 'Refunds and payment disputes' });
  expect(link.getAttribute('href')).toBe('/houses/h1/payments');
});

test('a lapsed house is closed to staff who are not money staff, payments included', () => {
  gate.current = { status: 'subscription_required' };
  check(PAYMENTS, { houseId: 'h1', lapsed: true });
  expect(screen.getByTestId('subscription-required-screen')).toBeTruthy();
  expect(screen.queryByText('payments only')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Refunds and payment disputes' })).toBeNull();
  expect(setParams).not.toHaveBeenCalled();
});

test("a resident's ended grace offers no refunds", () => {
  gate.current = { status: 'grace_expired' };
  check(PAYMENTS);
  expect(screen.getByTestId('subscription-required-screen')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Refunds and payment disputes' })).toBeNull();
});

test('without a way to set lapsed mode, the paywall shows with its link rather than a stuck page', () => {
  gate.current = { status: 'subscription_required', moneyStaff: true };
  render(
    <SubscriptionCheck houseId="h1" routeName={PAYMENTS} lapsedView={<p>payments only</p>}>
      <p>whole house</p>
    </SubscriptionCheck>,
  );
  expect(screen.getByTestId('subscription-required-screen')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Refunds and payment disputes' })).toBeTruthy();
  expect(screen.queryByText('payments only')).toBeNull();
});

test('a house that subscribes again clears lapsed mode', () => {
  check(PAYMENTS, { houseId: 'h1', lapsed: true });
  expect(screen.getByText('whole house')).toBeTruthy();
  expect(setParams).toHaveBeenCalledWith({ lapsed: undefined });
});

test('a lapsed page other than payments never sets lapsed mode', () => {
  gate.current = { status: 'subscription_required', moneyStaff: true };
  check('route-BalanceDashboard', { houseId: 'h1' });
  expect(screen.getByTestId('subscription-required-screen')).toBeTruthy();
  expect(setParams).not.toHaveBeenCalled();
});

describe('a house in its grace period', () => {
  const endsAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  test("an owner or manager gets the operator's notice with the billing link, and the house", () => {
    gate.current = { status: 'grace_period', endsAt };
    access.view = 'full';
    check('route-HouseSummary', { houseId: 'h1' });
    expect(screen.getByText('whole house')).toBeTruthy();
    const notice = screen.getByTestId('operator-grace-banner');
    expect(notice.textContent).toMatch(/subscription payment didn't go through/);
    const billing = screen.getByRole('link', { name: 'Manage subscription' });
    expect(billing.getAttribute('href')).toBe('https://web.example/my-account');
    expect(screen.queryByText('grace banner')).toBeNull();
  });

  test("a resident or peer leader keeps the residents' notice, with no billing link", () => {
    gate.current = { status: 'grace_period', endsAt };
    check('route-HouseSummary', { houseId: 'h1' });
    expect(screen.getByText('grace banner')).toBeTruthy();
    expect(screen.getByText('whole house')).toBeTruthy();
    expect(screen.queryByTestId('operator-grace-banner')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Manage subscription' })).toBeNull();
  });

  test('while the role is checked, neither notice shows', () => {
    gate.current = { status: 'grace_period', endsAt };
    access.view = 'checking';
    check('route-HouseSummary', { houseId: 'h1' });
    expect(screen.getByText('whole house')).toBeTruthy();
    expect(screen.queryByText('grace banner')).toBeNull();
    expect(screen.queryByTestId('operator-grace-banner')).toBeNull();
  });
});
