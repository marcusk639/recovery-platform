/** Format a dollar amount as a USD string, e.g. 150 → "$150.00" */
export function formatCurrency(amountInDollars: number): string {
  return `$${Math.abs(amountInDollars).toFixed(2)}`;
}

/** Convert cents to dollars and format, e.g. 15000 → "$150.00" */
export function formatCentsAsCurrency(amountInCents: number): string {
  return formatCurrency(amountInCents / 100);
}

/**
 * A resident's balance in cents: an amount due as it is ("$25.00"), a negative
 * balance as a credit ("$25.00 credit"). A combined payment pays rent first
 * (OD-4), so rentOwed below zero is common; it must never read as owed.
 */
export function formatBalanceCents(balanceInCents: number): string {
  const amount = formatCentsAsCurrency(balanceInCents);
  return balanceInCents < 0 ? `${amount} credit` : amount;
}

import { toDateSafe } from '../../util/firestore';

/**
 * Derive a user-friendly date string from any Firestore-like timestamp
 * (ISO string, Firestore Timestamp, {seconds}, Date, epoch ms). Returns
 * an em-dash when the input is not parseable as a date rather than
 * leaking the raw unparseable value to the UI.
 */
export function formatDate(value: unknown): string {
  const d = toDateSafe(value);
  if (!d) {
    return '—';
  }
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * What the resident sees when createPaymentIntent answers `alreadyPaid`: the
 * same amount was already paid today, so no new payment was started. Lives here,
 * not in services/payments, because screen tests mock that module wholesale.
 */
export const ALREADY_PAID_MESSAGE =
  'This payment already went through. Your balance will update shortly.';

/**
 * The Stripe description of a resident's rent payment. ResidentPayment and
 * RentPaymentScreen share one idempotency key for the same guest, house and
 * amount on a day (payments.rentPaymentIdempotencyKey, RENT-012), and Stripe
 * refuses a reused key with different parameters (idempotency_error), so both
 * must send exactly this. Lives here, not in services/payments, because screen
 * tests mock that module wholesale.
 */
export function rentPaymentDescription(houseName: string | null | undefined): string {
  return `Rent - ${houseName || 'House'}`;
}
