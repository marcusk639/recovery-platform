import type {HomeGroup} from '../../../types';
import type {Transaction} from '../../../types/domain/treasury';

export const INCOME_COLOR = '#4CAF50';
export const EXPENSE_COLOR = '#F44336';

const RESERVE_MAX = 10000;
const DEFAULT_RESERVE_INPUT = '600';

type TrialFlags = {isInTrial: boolean; isActive: boolean; isExpired: boolean};

export function isSubscriptionActive(trial: TrialFlags): boolean {
  return (trial.isInTrial && !trial.isExpired) || trial.isActive;
}

export function canManageTreasury(
  isAdmin: boolean,
  isTreasurer: boolean,
): boolean {
  return isAdmin || isTreasurer;
}

/** The pre-service-position `treasurers` array, kept during migration. */
export function isLegacyTreasurer(
  group: HomeGroup | undefined,
  uid: string | undefined,
): boolean {
  return group?.treasurers?.includes(uid || '') ?? false;
}

type Position = {name: string; currentHolderId?: string | null};

export function findTreasurerPosition<P extends Position>(
  positions: P[],
  uid: string | undefined,
): P | undefined {
  return positions.find(
    p => p.name.toLowerCase() === 'treasurer' && p.currentHolderId === uid,
  );
}

type NamedMember = {userId: string; name?: string};

/** The first member, in member order, who is an admin of the group. */
export function firstAdminName(
  group: HomeGroup | undefined,
  members: NamedMember[],
): string | undefined {
  const adminUids = group?.admins || [];
  if (adminUids.length === 0) {
    return undefined;
  }
  const adminMember = members.find(m => adminUids.includes(m.userId));
  return adminMember?.name || undefined;
}

export function handoffsForGroup<H extends {groupId: string}>(
  handoffs: H[],
  groupId: string,
): H[] {
  return handoffs.filter(h => h.groupId === groupId);
}

/** "$1234.50": no thousands separator, and "$-50.00" when negative. */
export function formatMoney(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/** Signed by type, not by the stored sign of the amount. */
export function formatTransactionAmount(
  transaction: Pick<Transaction, 'type' | 'amount'>,
): string {
  const sign = transaction.type === 'income' ? '+' : '-';
  return `${sign}$${Math.abs(transaction.amount).toFixed(2)}`;
}

export function transactionColor(type: Transaction['type']): string {
  return type === 'income' ? INCOME_COLOR : EXPENSE_COLOR;
}

export type ReserveCheck =
  | {ok: true; amount: number}
  | {ok: false; message: string};

/** parseFloat semantics: "12abc" is 12 and "1,500" is 1. */
export function validateReserveInput(input: string): ReserveCheck {
  const value = parseFloat(input);
  if (isNaN(value) || value < 0) {
    return {ok: false, message: 'Please enter a valid amount'};
  }
  if (value > RESERVE_MAX) {
    return {ok: false, message: 'Prudent reserve cannot exceed $10,000'};
  }
  return {ok: true, amount: value};
}

export function reserveInputFor(prudentReserve: number | undefined): string {
  return prudentReserve?.toString() || DEFAULT_RESERVE_INPUT;
}

export function shouldFetchTransactions(
  loadedCount: number,
  status: string,
): boolean {
  return loadedCount === 0 || status === 'idle';
}

export function shouldFetchStats(hasStats: boolean, status: string): boolean {
  return !hasStats || status === 'idle';
}

export function firstError(
  ...errors: (string | null | undefined)[]
): string | null | undefined {
  return errors.find(Boolean);
}
