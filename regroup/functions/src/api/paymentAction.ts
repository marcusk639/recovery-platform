import { logger } from 'firebase-functions';
import Stripe from 'stripe';
import { STRIPE_API_VERSION } from '../util/stripeApiVersion';
import { stripeErrorLogFields } from '../util/stripeErrorLog';

/**
 * Reactivate's 3-D Secure step. Reactivate has no trial, so Stripe charges
 * the saved card as it creates the replacement. When the bank asks the operator
 * to authenticate that payment, Stripe's default payment_behavior
 * (allow_incomplete) still creates the subscription, `incomplete`, with its
 * first invoice open and the PaymentIntent `requires_action`; the customer has
 * 23 hours to complete it, after which it ends as `incomplete_expired`. Stripe's
 * pattern is to pass that PaymentIntent's client secret to
 * stripe.handleNextAction in the browser:
 * https://docs.stripe.com/billing/subscriptions/overview#requires-action
 * Once paid, the subscription turns active and the subscription webhooks
 * write that status to the record, which already names it.
 */

export type PaymentActionClient = Pick<Stripe, 'subscriptions' | 'paymentIntents'>;

export type PaymentAction = { clientSecret: string };

/** Every PaymentIntent the invoice was paid with or attempted. */
const paymentIntentIdsOf = (invoice: Stripe.Invoice): string[] =>
  (invoice.payments?.data ?? []).flatMap(({ payment }) => {
    const pi = payment?.type === 'payment_intent' ? payment.payment_intent : undefined;
    const id = typeof pi === 'string' ? pi : pi?.id;
    return id ? [id] : [];
  });

/**
 * Short and without retries: this runs after the replacement is recorded and
 * must not push the callable past its 60 s timeout (the operator would see an
 * error for a plan that restarted). Without the step they finish in Manage Billing.
 */
const quickClient = (): PaymentActionClient =>
  new Stripe(process.env.STRIPE_SECRET_KEY!, {
    apiVersion: STRIPE_API_VERSION,
    timeout: 8000,
    maxNetworkRetries: 0,
  });

/**
 * The client secret of the PaymentIntent on the subscription's latest invoice
 * that is waiting for the bank's authentication (`requires_action`), or null
 * when there is none (a decline, nothing to pay) or the lookup failed. Runs
 * after the replacement is recorded, so it never throws: without the step the
 * operator is told to finish the payment in Manage Billing, whose invoice page
 * handles authentication too. Logs ids only, never the secret.
 */
export async function pendingPaymentAction(
  subscriptionId: string,
  client?: PaymentActionClient,
): Promise<PaymentAction | null> {
  try {
    const stripe = client ?? quickClient();
    // Invoice.payments is not included by default (API 2025-03-31.basil on).
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
      expand: ['latest_invoice.payments'],
    });
    const invoice = subscription.latest_invoice;
    if (!invoice || typeof invoice === 'string') return null;
    // The one waiting for the bank, whichever attempt it is.
    for (const paymentIntentId of paymentIntentIdsOf(invoice)) {
      const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
      if (paymentIntent.status !== 'requires_action' || !paymentIntent.client_secret) continue;
      logger.info('Reactivate payment needs the operator to authenticate it', {
        subscriptionId,
        paymentIntentId,
      });
      return { clientSecret: paymentIntent.client_secret };
    }
    return null;
  } catch (error) {
    logger.error('Reactivate could not look up its payment step; the operator is sent to Manage Billing', {
      subscriptionId,
      ...stripeErrorLogFields(error),
    });
    return null;
  }
}
