import {addMonths} from 'date-fns';
import type {Transaction} from '../../../types/domain/treasury';

/** Absolute value with two decimals: the sign is shown (or not) by callers. */
export const formatCurrency = (amount: number) =>
  `$${Math.abs(amount).toFixed(2)}`;

type TreasuryGroup = {admins: string[]; treasurers?: string[]} | undefined;

/** Admins and treasurers (listed on the group or holding the position). */
export function canAccessTreasury(
  group: TreasuryGroup,
  uid: string,
  isTreasurerFromPosition: boolean,
): boolean {
  const isAdmin = group?.admins.includes(uid) ?? false;
  const isTreasurer =
    isTreasurerFromPosition || (group?.treasurers?.includes(uid) ?? false);
  return isAdmin || isTreasurer;
}

type TrialStatus = {isInTrial: boolean; isExpired: boolean; isActive: boolean};

export const isSubscriptionActive = (trialStatus: TrialStatus) =>
  (trialStatus.isInTrial && !trialStatus.isExpired) || trialStatus.isActive;

/** True when the month after `selectedDate` would start in the future. */
export const isNextMonthDisabled = (selectedDate: Date, now: Date) =>
  addMonths(selectedDate, 1) > now;

/** Categories with a positive amount, in their original order. */
export const positiveCategoryEntries = (
  categories: {[key: string]: number} | undefined,
) => Object.entries(categories || {}).filter(([_, amount]) => amount > 0);

/** A sorted copy, oldest first; undated transactions sort as time 0. */
export const sortByCreatedAt = (transactions: Transaction[]) =>
  [...transactions].sort(
    (a, b) => (a.createdAt?.getTime() || 0) - (b.createdAt?.getTime() || 0),
  );

export const toError = (error: unknown) =>
  error instanceof Error ? error : new Error(String(error));

export const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback;

/** The share sheet rejects with this message when the user dismisses it. */
export const isShareDismissal = (message: string) =>
  message === 'User did not share';
