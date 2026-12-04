import type Stripe from 'stripe';

export const paymentIntentId = (clientSecret: string): string => clientSecret.split('_secret_')[0];

/** What the PaymentSheet does with a card: confirms the resident's intent. */
export async function confirmWithCard(
  stripe: Stripe,
  clientSecret: string,
  pm:
    | 'pm_card_visa'
    | 'pm_card_chargeDeclined'
    | 'pm_card_chargeDeclinedInsufficientFunds'
    | 'pm_card_chargeDeclinedExpiredCard'
    // Refunds that change status later (docs.stripe.com/testing#refunds): one fails
    // a few minutes after it succeeded, the other is pending, then succeeds.
    | 'pm_card_refundFail'
    | 'pm_card_pendingRefund'
    // Succeeds, then Stripe opens a dispute on it (one eligible for Smart Disputes).
    | 'pm_card_createAutoRepresentmentEligibleDispute',
): Promise<Stripe.PaymentIntent> {
  return stripe.paymentIntents.confirm(paymentIntentId(clientSecret), { payment_method: pm });
}
