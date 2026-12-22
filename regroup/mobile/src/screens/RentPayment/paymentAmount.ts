/**
 * The amount a resident chooses to pay on RentPaymentScreen (owner follow-up
 * 2026-12-17: part of the balance, not only all of it). Typed in dollars and
 * cents, paid in integer cents. Parsed from the string, never through a float:
 * parseFloat('0.29') * 100 is 28.999999999999996.
 *
 * The server caps any amount at what is owed less autopay in flight and
 * refuses more with a message marked for residents (callable/payments.ts), so
 * this check is for the resident's convenience, not the guard.
 */
import { formatCentsAsCurrency } from './rentPaymentHelpers';

/** Whole dollars, optionally with one or two decimal places. */
const DOLLARS = /^(\d+)(?:\.(\d{1,2}))?$/;

/** Integer cents for "12", "12.3" or "12.30"; null for anything else. */
export function parseDollarsToCents(text: string): number | null {
  const match = DOLLARS.exec(text.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** "150.00" for 15000: the text the amount field starts with. */
export function centsToAmountText(cents: number): string {
  const whole = Math.floor(cents / 100);
  return `${whole}.${String(cents - whole * 100).padStart(2, '0')}`;
}

/** The cents to pay, or the inline message saying why not. */
export function checkPaymentAmount(
  text: string,
  dueCents: number,
): { cents: number; error: null } | { cents: null; error: string } {
  const cents = parseDollarsToCents(text);
  if (cents === null) {
    return { cents: null, error: 'Enter an amount in dollars and cents, like 25.50.' };
  }
  if (cents <= 0) return { cents: null, error: 'Enter an amount more than $0.00.' };
  if (cents > dueCents) {
    return { cents: null, error: `The most you can pay is ${formatCentsAsCurrency(dueCents)}.` };
  }
  return { cents, error: null };
}
