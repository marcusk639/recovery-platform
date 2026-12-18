import type {HomeGroup, MeetingInstance, PaymentLinks} from '../../../types';

type MemberRoles = {userId: string; roles?: string[]};

export function isGroupAdmin(
  group: HomeGroup | undefined,
  uid: string | undefined,
): boolean {
  if (!group?.admins || !uid) {
    return false;
  }
  return group.admins.includes(uid);
}

export function isGroupUnclaimed(group: HomeGroup | undefined): boolean {
  return !group?.admins || group.admins.length === 0;
}

export function hasPendingAdminRequest(
  group: HomeGroup | undefined,
  uid: string | undefined,
): boolean {
  if (!group?.pendingAdminRequests || !uid) {
    return false;
  }
  return group.pendingAdminRequests.some(request => request.uid === uid);
}

export function isSecretaryOrAdmin(
  group: HomeGroup | undefined,
  members: MemberRoles[] | undefined,
  uid: string | undefined,
): boolean {
  if (isGroupAdmin(group, uid)) {
    return true;
  }
  const mine = members?.find(m => m.userId === uid);
  return mine?.roles?.includes('secretary') ?? false;
}

const PAYMENT_METHODS: {
  key: keyof PaymentLinks;
  label: string;
  color: string;
}[] = [
  {key: 'venmo', label: 'Venmo', color: '#008CFF'},
  {key: 'cashApp', label: 'Cash App', color: '#00D632'},
  {key: 'paypal', label: 'PayPal', color: '#003087'},
  {key: 'zelle', label: 'Zelle', color: '#6D1ED4'},
];

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export function enabledPaymentMethods(
  links: PaymentLinks | undefined,
): PaymentMethod[] {
  return PAYMENT_METHODS.filter(method => Boolean(links?.[method.key]));
}

export function canReceiveDonations(group: HomeGroup): boolean {
  return (
    Boolean(group.stripeConnectAccountId) ||
    enabledPaymentMethods(group.paymentLinks).length > 0
  );
}

const UPCOMING_LIMIT = 3;

export function upcomingInstances(
  instanceIds: string[] | undefined,
  all: Record<string, MeetingInstance | undefined>,
): MeetingInstance[] {
  return (instanceIds ?? [])
    .map(id => all[id])
    .filter((i): i is MeetingInstance => Boolean(i) && !i!.isCancelled)
    .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime())
    .slice(0, UPCOMING_LIMIT);
}

export type AnnualPrice = {unitAmount: number; currency: string};

/** "$24/year" for US dollars; other currencies as "20.00 EUR/year". */
export function formatAnnualPrice({unitAmount, currency}: AnnualPrice): string {
  const major = unitAmount / 100;
  if (currency.toLowerCase() === 'usd') {
    const dollars = Number.isInteger(major) ? `${major}` : major.toFixed(2);
    return `$${dollars}/year`;
  }
  return `${major.toFixed(2)} ${currency.toUpperCase()}/year`;
}

export function formatShortDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}
