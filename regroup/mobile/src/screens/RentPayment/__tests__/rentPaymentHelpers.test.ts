/**
 * M3: a negative balance is a credit (OD-4: a combined payment pays rent
 * first, so rentOwed goes below zero). It must never read as an amount due.
 */
import {
  formatBalanceCents,
  formatCentsAsCurrency,
  rentPaymentDescription,
} from '../rentPaymentHelpers';

describe('formatBalanceCents', () => {
  it('shows an amount due as it is', () => {
    expect(formatBalanceCents(2500)).toBe('$25.00');
  });

  it('shows a negative balance as a credit', () => {
    expect(formatBalanceCents(-2500)).toBe('$25.00 credit');
  });

  it('shows a zero balance as $0.00', () => {
    expect(formatBalanceCents(0)).toBe('$0.00');
  });
});

describe('formatCentsAsCurrency', () => {
  it('still formats an amount (payments, refunds) unsigned', () => {
    expect(formatCentsAsCurrency(15000)).toBe('$150.00');
  });
});

// M4: one description for every rent payment screen, since they share the
// idempotency key (payments.rentPaymentIdempotencyKey).
describe('rentPaymentDescription', () => {
  it('names the house', () => {
    expect(rentPaymentDescription('Serenity House')).toBe('Rent - Serenity House');
  });

  it('falls back when the house has no name', () => {
    expect(rentPaymentDescription(undefined)).toBe('Rent - House');
    expect(rentPaymentDescription('')).toBe('Rent - House');
  });
});
