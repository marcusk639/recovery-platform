/**
 * What has to hold before house money staff may refund a rent payment from the
 * app (refundRentPayment). Pure: the callable reads the payment record, the
 * house and Stripe's PaymentIntent (with its charge), and this decides.
 *
 * The refund itself is paid from the platform balance (rent is a destination
 * charge). The charge.refunded webhook then reverses the house's share of the
 * transfer, by the one policy for app and Dashboard refunds (houseShare.ts).
 * So a refund is allowed only while that transfer still belongs to this
 * house's account: after a disconnect there is nothing to reverse, and
 * platform support decides in the Stripe Dashboard (design §4).
 */
import type Stripe from 'stripe';
import { HttpsError } from 'firebase-functions/v2/https';
import { supportAddress } from '../util/supportAddress';

export interface RefundTarget {
  charge: Stripe.Charge;
  chargeId: string;
  /** The transfer to the house; null only for a charge adopted without checks. */
  transferId: string | null;
  /** What Stripe will still refund on the charge. */
  refundableCents: number;
  /** Already refunded on the charge (the webhook's running total starts here). */
  refundedBeforeCents: number;
}

/** The payment record fields the checks read (written by the webhook). */
export interface PaymentRecordFields {
  houseId?: unknown;
  status?: unknown;
  stripePaymentIntentId?: unknown;
  disputed?: unknown;
  currency?: unknown;
  /** Refunds that failed or were canceled after they were made (webhooks/refundFailureRent.ts). */
  refundFailures?: unknown;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

const refuse = (message: string): never => {
  throw new HttpsError('failed-precondition', message);
};

/**
 * A disputed payment is support's to settle, never a refund (owner decision
 * 2026-12-01): refunding while the bank's dispute runs can pay the resident
 * twice. The refusal names the support address, and `details` lets the app
 * word it itself.
 */
const refuseDisputed = (): never => {
  const supportEmail = supportAddress();
  throw new HttpsError(
    'failed-precondition',
    "This payment is disputed with the resident's bank, so it can't be refunded here. " +
      `Contact Regroup support at ${supportEmail}.`,
    { reason: 'disputed', supportEmail },
  );
};

/**
 * After a refund to the card or bank account fails, Stripe refuses another refund
 * of the charge ("A previous attempt to refund charge … failed", test mode
 * 2026-12-03; docs.stripe.com/refunds#failed-refunds: "arrange an alternative way").
 * A canceled refund never reached the customer, so it doesn't block one. An entry
 * with no status counts as failed.
 */
const hasFailedRefund = (failures: unknown): boolean =>
  typeof failures === 'object' &&
  failures !== null &&
  Object.values(failures as Record<string, unknown>).some(
    (entry) => (entry as { refundStatus?: unknown } | null)?.refundStatus !== 'canceled',
  );

const refuseAfterFailedRefund = (): never => {
  const supportEmail = supportAddress();
  throw new HttpsError(
    'failed-precondition',
    "This payment's earlier refund didn't reach the resident, and Stripe won't refund it again. " +
      `Refund the resident another way, or contact Regroup support at ${supportEmail}.`,
    { reason: 'refund-failed', supportEmail },
  );
};

/** The record alone: an app payment of this house that succeeded and isn't disputed. */
export function checkPaymentRecord(paymentId: string, payment: PaymentRecordFields): void {
  // Manual payments (cash, check) have no PaymentIntent: nothing to refund in Stripe.
  if (payment.stripePaymentIntentId !== paymentId) {
    refuse('Only a payment made in the app can be refunded here.');
  }
  if (payment.status !== 'succeeded') refuse('Only a payment that went through can be refunded.');
  if (payment.disputed === true) refuseDisputed();
  if (hasFailedRefund(payment.refundFailures)) refuseAfterFailedRefund();
  if (payment.currency !== undefined && payment.currency !== 'usd') {
    refuse('Only a payment in US dollars can be refunded here.');
  }
}

/**
 * Stripe's side: the intent names this house, its charge succeeded, isn't
 * disputed, still transfers to the house's connected account, and has money
 * left to refund.
 */
export function refundTarget(
  houseId: string,
  houseStripeAccountId: unknown,
  intent: Stripe.PaymentIntent,
): RefundTarget {
  if (intent.metadata?.houseId !== houseId) refuse('This payment is not one of this house.');
  const charge = intent.latest_charge;
  if (!charge || typeof charge === 'string' || charge.status !== 'succeeded') {
    return refuse('Only a payment that went through can be refunded.');
  }
  if (charge.disputed) refuseDisputed();
  const destination = idOf(charge.transfer_data?.destination);
  const transferId = idOf(charge.transfer);
  if (
    typeof houseStripeAccountId !== 'string' ||
    houseStripeAccountId === '' ||
    destination !== houseStripeAccountId ||
    !transferId
  ) {
    refuse(
      "This payment went to a bank account the house no longer uses, so it can't be refunded in the app. Contact Regroup support.",
    );
  }
  const target = chargeTarget(charge);
  if (target.refundableCents <= 0) refuse('This payment has already been refunded in full.');
  return target;
}

/** The charge's refund figures, with no checks: for a refund Stripe already made. */
export function chargeTarget(charge: Stripe.Charge): RefundTarget {
  const refundedBeforeCents = charge.amount_refunded ?? 0;
  return {
    charge,
    chargeId: charge.id,
    transferId: idOf(charge.transfer),
    refundableCents: charge.amount - refundedBeforeCents,
    refundedBeforeCents,
  };
}

/** The requested amount, in cents, within what is left to refund. */
export function checkRefundAmount(amountCents: number, target: RefundTarget): void {
  if (amountCents > target.refundableCents) {
    throw new HttpsError(
      'out-of-range',
      `At most $${(target.refundableCents / 100).toFixed(2)} of this payment can be refunded.`,
      { refundableCents: target.refundableCents },
    );
  }
}
