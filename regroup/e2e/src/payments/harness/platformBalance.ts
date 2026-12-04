/**
 * Test mode only: card payments land in the platform's pending balance, so a
 * fresh sandbox can't fund a transfer from the platform (a failed refund's
 * payback, refundPaybackPay.ts). Stripe's test card 4000000000000077
 * (pm_card_bypassPending) puts a charge straight into the available balance
 * (docs.stripe.com/testing#available-balance). Transfers draw on the card
 * part of it, so that is the part checked.
 */
import type Stripe from 'stripe';
import { waitFor } from './waitFor';

const cardAvailable = async (stripe: Stripe): Promise<number> => {
  const usd = (await stripe.balance.retrieve()).available.find((b) => b.currency === 'usd');
  return usd?.source_types?.card ?? usd?.amount ?? 0;
};

/** Makes the platform's available card balance at least `cents`, and waits until it is. */
export async function topUpAvailableBalance(stripe: Stripe, cents: number): Promise<number> {
  const before = await cardAvailable(stripe);
  if (before < cents) {
    await stripe.paymentIntents.create({
      // Stripe keeps its card fee (2.9% + 30¢) out of what becomes available.
      amount: Math.ceil((cents - before) / 0.95) + 1000,
      currency: 'usd',
      payment_method_types: ['card'],
      payment_method: 'pm_card_bypassPending',
      confirm: true,
      description: 'payment suite: platform available balance for refund paybacks',
    });
  }
  return waitFor(
    () => cardAvailable(stripe),
    (available) => available >= cents,
    60000,
  );
}
