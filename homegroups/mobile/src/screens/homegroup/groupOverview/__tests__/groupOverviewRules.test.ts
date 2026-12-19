import {
  canReceiveDonations,
  enabledPaymentMethods,
  formatAnnualPrice,
  formatShortDate,
  hasPendingAdminRequest,
  isGroupAdmin,
  isGroupUnclaimed,
  isSecretaryOrAdmin,
  upcomingInstances,
} from '../groupOverviewRules';
import type {HomeGroup, MeetingInstance} from '../../../../types';

const group = (fields: Partial<HomeGroup>) => fields as HomeGroup;

describe('isGroupAdmin', () => {
  it('is true only for a uid listed in admins', () => {
    expect(isGroupAdmin(group({admins: ['u1']}), 'u1')).toBe(true);
    expect(isGroupAdmin(group({admins: ['u1']}), 'u2')).toBe(false);
  });

  it('is false with no group, no admins or no signed-in user', () => {
    expect(isGroupAdmin(undefined, 'u1')).toBe(false);
    expect(isGroupAdmin(group({}), 'u1')).toBe(false);
    expect(isGroupAdmin(group({admins: ['u1']}), undefined)).toBe(false);
  });
});

describe('isGroupUnclaimed', () => {
  it('is true when admins is missing or empty', () => {
    expect(isGroupUnclaimed(group({}))).toBe(true);
    expect(isGroupUnclaimed(group({admins: []}))).toBe(true);
    expect(isGroupUnclaimed(undefined)).toBe(true);
  });

  it('is false once any admin exists', () => {
    expect(isGroupUnclaimed(group({admins: ['u1']}))).toBe(false);
  });
});

describe('hasPendingAdminRequest', () => {
  const g = group({
    pendingAdminRequests: [{uid: 'u1'}] as HomeGroup['pendingAdminRequests'],
  });

  it('matches the signed-in user only', () => {
    expect(hasPendingAdminRequest(g, 'u1')).toBe(true);
    expect(hasPendingAdminRequest(g, 'u2')).toBe(false);
  });

  it('is false with no requests or no user', () => {
    expect(hasPendingAdminRequest(group({}), 'u1')).toBe(false);
    expect(hasPendingAdminRequest(g, undefined)).toBe(false);
  });
});

describe('isSecretaryOrAdmin', () => {
  it('is true for an admin with no member record', () => {
    expect(isSecretaryOrAdmin(group({admins: ['u1']}), [], 'u1')).toBe(true);
  });

  it('is true for a member with the secretary role', () => {
    const members = [{userId: 'u1', roles: ['secretary']}];
    expect(isSecretaryOrAdmin(group({admins: []}), members, 'u1')).toBe(true);
  });

  it("ignores another member's secretary role", () => {
    const members = [{userId: 'u2', roles: ['secretary']}];
    expect(isSecretaryOrAdmin(group({admins: []}), members, 'u1')).toBe(false);
  });

  it('is false for a member with other roles', () => {
    const members = [{userId: 'u1', roles: ['treasurer']}];
    expect(isSecretaryOrAdmin(group({}), members, 'u1')).toBe(false);
  });
});

describe('enabledPaymentMethods', () => {
  it('lists configured methods in display order with brand colors', () => {
    const methods = enabledPaymentMethods({zelle: 'z', venmo: '@v'});
    expect(methods).toEqual([
      {key: 'venmo', label: 'Venmo', color: '#008CFF'},
      {key: 'zelle', label: 'Zelle', color: '#6D1ED4'},
    ]);
  });

  it('skips empty strings and handles no links', () => {
    expect(enabledPaymentMethods({venmo: ''})).toEqual([]);
    expect(enabledPaymentMethods(undefined)).toEqual([]);
  });
});

describe('canReceiveDonations', () => {
  it('is true with a Stripe account or any payment link', () => {
    expect(canReceiveDonations(group({stripeConnectAccountId: 'a'}))).toBe(
      true,
    );
    expect(canReceiveDonations(group({paymentLinks: {paypal: 'p'}}))).toBe(
      true,
    );
  });

  it('is false with neither', () => {
    expect(canReceiveDonations(group({paymentLinks: {}}))).toBe(false);
    expect(canReceiveDonations(group({}))).toBe(false);
  });
});

describe('upcomingInstances', () => {
  const inst = (id: string, day: number, isCancelled = false) =>
    ({
      instanceId: id,
      scheduledAt: new Date(2026, 0, day),
      isCancelled,
    } as MeetingInstance);

  it('drops cancelled and unknown ids, sorts by date, keeps the first three', () => {
    const all = {
      a: inst('a', 1),
      b: inst('b', 2),
      x: inst('x', 3, true),
      c: inst('c', 4),
      d: inst('d', 5),
    };
    const result = upcomingInstances(['d', 'missing', 'a', 'x', 'c', 'b'], all);
    expect(result.map(i => i.instanceId)).toEqual(['a', 'b', 'c']);
  });

  it('returns an empty list when there are no ids', () => {
    expect(upcomingInstances(undefined, {})).toEqual([]);
  });
});

describe('formatAnnualPrice', () => {
  it('formats whole US dollar amounts without cents', () => {
    expect(formatAnnualPrice({unitAmount: 2400, currency: 'usd'})).toBe(
      '$24/year',
    );
  });

  it('keeps cents when the amount has them', () => {
    expect(formatAnnualPrice({unitAmount: 1250, currency: 'usd'})).toBe(
      '$12.50/year',
    );
  });

  it('spells out other currencies by code', () => {
    expect(formatAnnualPrice({unitAmount: 2000, currency: 'eur'})).toBe(
      '20.00 EUR/year',
    );
  });
});

describe('formatShortDate', () => {
  it('formats as "Mon D, YYYY" in en-US', () => {
    expect(formatShortDate(new Date(2026, 0, 5))).toBe('Jan 5, 2026');
  });
});
