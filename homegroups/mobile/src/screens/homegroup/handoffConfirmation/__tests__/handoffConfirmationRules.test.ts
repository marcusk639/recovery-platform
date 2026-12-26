import {
  balanceChangeSince,
  completeHandoffMessage,
  formatCurrency,
  shouldShowUpsell,
  UPSELL_DISMISSED_KEY,
  UPSELL_SNOOZE_MS,
} from '../handoffConfirmationRules';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 5, 15, 12);

describe('constants', () => {
  it('stores the dismissal under a fixed key with a 7-day snooze', () => {
    expect(UPSELL_DISMISSED_KEY).toBe('handoff_upsell_dismissed_at');
    expect(UPSELL_SNOOZE_MS).toBe(7 * DAY);
  });
});

describe('formatCurrency', () => {
  it.each([
    [0, '$0.00'],
    [5, '$5.00'],
    [12.5, '$12.50'],
    [0.005, '$0.01'],
    [1.005, '$1.00'],
    [99.999, '$100.00'],
    [1234567.891, '$1234567.89'],
    [-5, '$-5.00'],
    [-0.001, '$-0.00'],
  ])('formats %p as %s', (amount, shown) => {
    expect(formatCurrency(amount)).toBe(shown);
  });
});

describe('balanceChangeSince', () => {
  it('is the current balance minus the balance at initiation', () => {
    expect(balanceChangeSince({balance: 150}, {balanceAtHandoff: 100})).toBe(
      50,
    );
    expect(balanceChangeSince({balance: 75.5}, {balanceAtHandoff: 100})).toBe(
      -24.5,
    );
  });

  it('is 0 while the stats are not loaded, whatever the old balance', () => {
    expect(balanceChangeSince(undefined, {balanceAtHandoff: 100})).toBe(0);
  });

  it('treats a missing handoff or a 0 balance at initiation as 0', () => {
    expect(balanceChangeSince({balance: 20}, undefined)).toBe(20);
    expect(balanceChangeSince({balance: 20}, {balanceAtHandoff: 0})).toBe(20);
  });

  it('keeps float residue (pre-existing)', () => {
    const change = balanceChangeSince(
      {balance: 0.3},
      {balanceAtHandoff: 0.1 + 0.2},
    );
    expect(change).not.toBe(0);
    expect(change).toBeLessThan(0);
  });
});

describe('shouldShowUpsell', () => {
  it.each([null, ''])('shows when never dismissed (%p)', stored => {
    expect(shouldShowUpsell(stored, NOW)).toBe(true);
  });

  it.each([
    ['just now', 0, false],
    ['3 days ago', 3 * DAY, false],
    ['exactly 7 days ago', 7 * DAY, false],
    ['7 days and 1 ms ago', 7 * DAY + 1, true],
    ['30 days ago', 30 * DAY, true],
  ])('dismissed %s: %p', (_label, ago, shown) => {
    expect(shouldShowUpsell(String(NOW - ago), NOW)).toBe(shown);
  });

  it('does not show for a stored value that is not a number (pre-existing)', () => {
    expect(shouldShowUpsell('not-a-time', NOW)).toBe(false);
  });
});

describe('completeHandoffMessage', () => {
  it('names the new treasurer and the current balance', () => {
    expect(completeHandoffMessage('Bailey Sample', 321.5)).toBe(
      'This will transfer the treasurer role to Bailey Sample.\n\nCurrent Balance: $321.50\n\nThis action cannot be undone.',
    );
  });

  it('interpolates a missing name as "undefined" (pre-existing)', () => {
    expect(completeHandoffMessage(undefined, 0)).toContain(
      'role to undefined.\n\nCurrent Balance: $0.00',
    );
  });
});
