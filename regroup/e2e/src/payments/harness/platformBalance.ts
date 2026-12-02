/**
 * Test mode only: card payments land in the platform's pending balance, so a
 * fresh sandbox can't fund a transfer from the platform (a failed refund's
 * payback, refundPaybackPay.ts). Stripe's test card 4000000000000077
 * (pm_card_bypassPending) puts a charge straight into the available balance
 * (docs.stripe.com/testing#available-balance).
 */
import type Stripe from 'stripe';

export async function topUpAvailableBalance(stripe: Stripe, cents: number): Promise<void> {
  const before = (await stripe.balance.retrieve()).available.find((b) => b.currency === 'usd');
  if ((before?.amount ?? 0) >= cents) return;
  await stripe.paymentIntents.create({
    amount: cents,
    currency: 'usd',
    payment_method_types: ['card'],
    payment_method: 'pm_card_bypassPending',
    confirm: true,
    description: 'payment suite: platform available balance for refund paybacks',
  });
}
