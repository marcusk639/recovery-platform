/**
 * How much rent a house gives back when a payment is refunded or lost to a
 * dispute.
 *
 * Rent is a destination charge with `application_fee_amount`: Stripe transfers
 * the FULL charge to the house and collects the fee back to the platform, so
 * the transfer can be reversed for up to the whole charge. The fee is the
 * platform margin plus the estimated Stripe processing cost (util/rentFee.ts),
 * and Stripe returns neither its processing fee on a refund nor on a dispute.
 *
 * Policy (owner decision 2026-11-29): the house returns the rent less only the
 * platform margin on it. The house bears the processing cost, as it does on
 * every payment, and the platform gives up its margin and comes out at zero.
 * The margin is the one recorded on the charge when it was created
 * (`metadata.platformMarginCents`, copied from the PaymentIntent), never
 * recomputed, because the fee rates are configurable and change.
 *
 * A charge without a usable recorded margin (created before this, or with
 * metadata that doesn't fit its fee) keeps the earlier rule: the house returns
 * its net share, `amount × (charge − fee) / charge`, and the platform absorbs
 * the processing cost. That rule takes less from the house, never more.
 */
import type Stripe from 'stripe';

type ChargeAmounts = Pick<Stripe.Charge, 'amount' | 'application_fee_amount'>;
type ChargeWithMargin = ChargeAmounts & { metadata?: Stripe.Metadata | null };

/** The earlier rule: the part of `amount` the house netted, pro rata to charge minus fee. */
export function houseNetShare(amount: number, charge: ChargeAmounts): number {
  if (!(amount > 0) || !(charge.amount > 0)) return 0;
  const fee = charge.application_fee_amount ?? 0;
  return Math.max(0, Math.round((amount * (charge.amount - fee)) / charge.amount));
}

/**
 * The platform margin recorded on the charge, or null when there is none to
 * trust: absent, not a whole number of cents, or larger than the fee.
 */
export function platformMarginOf(charge: ChargeWithMargin): number | null {
  const raw = charge.metadata?.platformMarginCents;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const fee = charge.application_fee_amount;
  if (typeof fee !== 'number') return null;
  const margin = Number(raw);
  if (margin > fee || margin > charge.amount) return null;
  return margin;
}

function shareLessMargin(amount: number, charge: ChargeAmounts, margin: number): number {
  return Math.max(0, Math.round((amount * (charge.amount - margin)) / charge.amount));
}

/** What the house gives back for `amount` of this charge, by the policy above. */
export function houseShareOf(amount: number, charge: ChargeWithMargin): number {
  if (!(amount > 0) || !(charge.amount > 0)) return 0;
  const margin = platformMarginOf(charge);
  if (margin === null) return houseNetShare(amount, charge);
  return shareLessMargin(amount, charge, margin);
}

/**
 * The house's share of everything refunded on the charge so far, for a charge
 * with a recorded margin. Reversing the difference from what refunds already
 * took makes any number of partial refunds sum exactly to the share of their
 * total: rounding each one alone can take the margin, a cent at a time.
 */
export function refundShareThrough(refundedSoFar: number, charge: ChargeWithMargin): number {
  return houseShareOf(Math.min(refundedSoFar, charge.amount), charge);
}

/**
 * What a new refund of `amount` will take from the house when `refundedBefore`
 * is already refunded on the charge: the running-total step the webhook
 * reverses (transferReversals.ts), or the net share for a charge without a
 * recorded margin. The refund callable shows it before the house confirms;
 * the webhook stays the one that moves the money.
 */
export function houseCostOfRefund(
  amount: number,
  charge: ChargeWithMargin,
  refundedBefore: number,
): number {
  if (!(amount > 0)) return 0;
  if (platformMarginOf(charge) === null) return houseNetShare(amount, charge);
  const before = Math.max(0, refundedBefore);
  return refundShareThrough(before + amount, charge) - refundShareThrough(before, charge);
}
