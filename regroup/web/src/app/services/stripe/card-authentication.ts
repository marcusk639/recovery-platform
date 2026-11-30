import { StripeService } from 'ngx-stripe';

/**
 * 3-D Secure in the browser (S4). Two server answers hand the browser an
 * authentication step:
 * - createOperatorSubscription refuses a card whose bank asks for 3-D Secure at
 *   setup with `failed-precondition` and `details.reason`
 *   `card-authentication-required`, `details.setupIntentId` and
 *   `details.clientSecret`. No subscription exists. The browser authenticates
 *   that SetupIntent, then calls checkout again with its id.
 * - reactivateOperatorSubscription returns `paymentAction.clientSecret` when the
 *   restarted plan's first payment needs the bank's confirmation.
 * Both are finished with Stripe.js `handleNextAction`, Stripe's step for an
 * intent confirmed on the server:
 * https://docs.stripe.com/payments/finalize-payments-on-the-server?platform=web&type=setup#next-actions
 * https://docs.stripe.com/billing/subscriptions/overview#requires-action
 */

export const CARD_AUTHENTICATION_REASON = 'card-authentication-required';

/** Authenticates the intent with this client secret; rejects with `{ message }`. */
export type CardAuthenticator = (clientSecret: string) => Promise<void>;

export type CardAuthenticationStep = { setupIntentId: string; clientSecret: string };

export const NOT_CONFIRMED_MESSAGE =
  "Your bank didn't confirm this card, and you have not been charged. Please try again or use a different card.";
const UNAVAILABLE_MESSAGE =
  "We couldn't open your bank's confirmation. Please reload the page and try again.";

/** The 3-D Secure step a checkout error hands the browser, or null. */
export function cardAuthenticationStep(error: unknown): CardAuthenticationStep | null {
  const details = (error as { details?: unknown } | null)?.details as
    { reason?: unknown; setupIntentId?: unknown; clientSecret?: unknown } | undefined;
  if (!details || details.reason !== CARD_AUTHENTICATION_REASON) {
    return null;
  }
  const { setupIntentId, clientSecret } = details;
  if (typeof setupIntentId !== 'string' || typeof clientSecret !== 'string') {
    return null;
  }
  return { setupIntentId, clientSecret };
}

type NextActionResult = {
  error?: { message?: string };
  setupIntent?: { status?: string };
  paymentIntent?: { status?: string };
};
// Stripe.js v3 (index.html loads it from js.stripe.com) has handleNextAction;
// the @stripe/stripe-js 1.5 types behind ngx-stripe 9 predate it.
type StripeWithNextAction = {
  handleNextAction?: (options: { clientSecret: string }) => Promise<NextActionResult>;
};

/** A CardAuthenticator that shows the bank's step with Stripe.js. Browser only. */
export function stripeCardAuthenticator(stripeService: StripeService): CardAuthenticator {
  return async (clientSecret: string) => {
    const stripe = stripeService.getInstance() as unknown as StripeWithNextAction | undefined;
    if (!stripe || typeof stripe.handleNextAction !== 'function') {
      throw { message: UNAVAILABLE_MESSAGE };
    }
    let result: NextActionResult;
    try {
      result = await stripe.handleNextAction({ clientSecret });
    } catch (thrown) {
      // Stripe.js throws (rather than returning `error`) for an intent in an
      // unexpected state; an Error's message is not an own, spreadable property.
      throw { message: (thrown as { message?: string } | null)?.message || NOT_CONFIRMED_MESSAGE };
    }
    if (result.error) {
      // Stripe's message for the operator (e.g. the bank declined the check).
      throw { message: result.error.message || NOT_CONFIRMED_MESSAGE };
    }
    const status = (result.setupIntent || result.paymentIntent || {}).status;
    if (status !== 'succeeded') {
      throw { message: NOT_CONFIRMED_MESSAGE };
    }
  };
}
