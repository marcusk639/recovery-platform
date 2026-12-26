/**
 * Pure rules for HandoffConfirmationScreen: money formatting, the balance
 * change since the handoff began, and the upsell's 7-day snooze.
 */

export const UPSELL_DISMISSED_KEY = 'handoff_upsell_dismissed_at';
export const UPSELL_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

/** Dollars with two decimals; a negative amount reads "$-5.00". */
export const formatCurrency = (amount: number) => `$${amount.toFixed(2)}`;

/**
 * Current balance minus the balance when the handoff was initiated, or 0
 * while the treasury stats are not loaded.
 */
export const balanceChangeSince = (
  currentStats: {balance: number} | undefined,
  handoff: {balanceAtHandoff: number} | undefined,
) =>
  currentStats ? currentStats.balance - (handoff?.balanceAtHandoff || 0) : 0;

/**
 * Whether to offer the upsell: never dismissed, or dismissed more than
 * UPSELL_SNOOZE_MS before `now`. `dismissedAt` is the stored epoch-ms string.
 */
export const shouldShowUpsell = (dismissedAt: string | null, now: number) =>
  !dismissedAt || now - Number(dismissedAt) > UPSELL_SNOOZE_MS;

/** The confirm alert's message before completing the handoff. */
export const completeHandoffMessage = (
  newTreasurerName: string | undefined,
  currentBalance: number,
) =>
  `This will transfer the treasurer role to ${newTreasurerName}.\n\nCurrent Balance: ${formatCurrency(
    currentBalance,
  )}\n\nThis action cannot be undone.`;
