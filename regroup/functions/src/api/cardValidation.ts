import { logger } from 'firebase-functions';
import { HttpsError } from 'firebase-functions/v2/https';
import Stripe from 'stripe';
import { mapStripeError } from '../util/stripe';

/**
 * The minimal slice of the Stripe client this module needs. It is injected by the
 * caller (`api/stripe.ts`) rather than imported from it, which keeps this module
 * free of a circular dependency on the lazy client Proxy and makes it trivially
 * mockable without reaching for the `stripe` package.
 */
export type CardValidationClient = Pick<Stripe, 'setupIntents' | 'customers'>;

/**
 * 3DS / additional-verification outcome where the browser can't be handed the
 * step: the legacy path (no operator to tie the SetupIntent to) and a
 * requires_action with no client secret.
 */
export const CARD_REQUIRES_ACTION_MESSAGE =
  'This card requires additional verification. Please try a different card.';

/**
 * Checkout's 3-D Secure step (S4). A card whose bank asks for authentication at
 * setup is confirmed in the browser (stripe.handleNextAction on this
 * SetupIntent's client secret), then the checkout is called again with the
 * SetupIntent's id (api/checkoutCardSetup.ts). A client that doesn't know the
 * reason shows this message, and no subscription exists.
 */
export const CARD_AUTHENTICATION_REQUIRED_MESSAGE =
  'Your bank needs you to confirm this card before your plan can start.';

/** Tags checkout's SetupIntent; the second call accepts only one carrying it. */
export const CHECKOUT_SETUP_PURPOSE = 'regroup_checkout';

/** `details.reason` of the HttpsError that hands the browser the 3-D Secure step. */
export const CARD_AUTHENTICATION_REASON = 'card-authentication-required';

export type CardValidationOptions = {
  /**
   * The operator checking out. With it, the SetupIntent carries their uid and a
   * card needing 3-D Secure keeps its customer and returns the browser step
   * instead of being refused. Without it (the unreachable legacy path), a card
   * needing it is refused as before.
   */
  authenticateFor?: string;
};

/** Any other non-`succeeded` SetupIntent outcome. */
export const CARD_UNUSABLE_MESSAGE =
  'This payment method could not be verified. Please try a different card.';

/**
 * Sanitized view of a Stripe error for logging. Stripe error objects can embed the
 * PaymentMethod (billing_details name/email, card last4), so never log the raw
 * object — the cross-product PII rule forbids it. Type/code/decline_code/request id
 * are the diagnostic content and carry no PII.
 */
const describeStripeError = (error: unknown) => {
  const e = error as {
    type?: unknown;
    code?: unknown;
    decline_code?: unknown;
    requestId?: unknown;
  };
  return {
    stripeErrorType: typeof e?.type === 'string' ? e.type : 'unknown',
    stripeErrorCode: typeof e?.code === 'string' ? e.code : undefined,
    declineCode: typeof e?.decline_code === 'string' ? e.decline_code : undefined,
    stripeRequestId: typeof e?.requestId === 'string' ? e.requestId : undefined,
  };
};

/**
 * Deletes a Stripe customer whose card just failed validation.
 *
 * The customer was created moments earlier by `createCustomer` and has no
 * subscription, invoice, or payment history, so deleting it is safe and keeps the
 * invariant "a Stripe customer exists only for an operator who passed validation".
 * Best-effort: a cleanup failure is logged but never masks the card error, since
 * the card error is what the operator needs to see.
 */
const discardUnvalidatedCustomer = async (
  client: CardValidationClient,
  customerId: string,
): Promise<void> => {
  try {
    await client.customers.del(customerId);
  } catch (error) {
    logger.error('Failed to delete customer after card validation failure', {
      customerId,
      ...describeStripeError(error),
    });
  }
};

/**
 * Confirms an off-session SetupIntent against a just-attached payment method so an
 * unusable card fails signup immediately.
 *
 * Why this is needed: every new subscription carries `trial_period_days`
 * (TRIAL_PERIOD_DAYS), so nothing is charged at signup. Without this check a
 * declined card produces a fully successful signup and the failure only surfaces
 * TRIAL_PERIOD_DAYS later as an `invoice.payment_failed` webhook.
 *
 * Contract: resolves only when the SetupIntent reached `succeeded`. On any other
 * outcome it throws an HttpsError — callers MUST NOT create a subscription if
 * this rejects — and deletes the customer, except for checkout's 3-D Secure
 * step (options.authenticateFor), whose customer the second call subscribes.
 */
export const assertPaymentMethodUsable = async (
  client: CardValidationClient,
  customerId: string,
  paymentMethodId: string,
  options: CardValidationOptions = {},
): Promise<void> => {
  const userId = options.authenticateFor;
  let setupIntent: Stripe.SetupIntent;
  try {
    setupIntent = await client.setupIntents.create({
      customer: customerId,
      payment_method: paymentMethodId,
      // Explicit card-only: keeps redirect-based methods (which would demand a
      // return_url) out of an off-session confirm, and makes the outcome set
      // deterministic (succeeded / requires_action / decline error).
      //
      // Stripe offers allowed_payment_method_types as the way to express an
      // allowlist and encourages switching to it; it does not forbid
      // payment_method_types. Switching here waits on BOTH an SDK upgrade and a
      // deliberate pin bump:
      //   - SDK: stripe@20.3.1 declares allowed_payment_method_types on neither
      //     SetupIntents nor PaymentIntents. Verifiable locally — zero hits
      //     across node_modules/stripe/types/{SetupIntents,SetupIntentsResource,
      //     PaymentIntents,PaymentIntentsResource}.d.ts.
      //   - API version: per Stripe's web changelog the parameter arrives in a
      //     version later than the 2026-01-28.clover pinned in
      //     util/stripeApiVersion.ts. That date is not checkable from this repo,
      //     so confirm it against the changelog before acting on it.
      //
      // The swap is also NOT like-for-like, which matters more than the version:
      // allowed_payment_method_types SILENTLY FILTERS incompatible methods,
      // whereas payment_method_types errors on one. This call site depends on the
      // erroring behaviour — a determinate succeeded / requires_action / decline
      // outcome. Under silent filtering a misconfiguration degrades quietly
      // instead, so adopting it needs a deliberate decision about that tradeoff.
      //
      // Do not "fix" this by deleting the line: an off-session confirm with
      // redirect methods enabled fails for want of a return_url.
      payment_method_types: ['card'],
      usage: 'off_session',
      confirm: true,
      // Server-set: a publishable key can confirm a SetupIntent but not change
      // its metadata, so the second call can trust whose checkout this is.
      ...(userId ? { metadata: { userId, purpose: CHECKOUT_SETUP_PURPOSE } } : {}),
    });
  } catch (error) {
    logger.error('Card validation SetupIntent failed', {
      customerId,
      ...describeStripeError(error),
    });
    await discardUnvalidatedCustomer(client, customerId);
    // mapStripeError surfaces Stripe's own decline copy for a StripeCardError
    // (useful and safe for the operator) and a generic message otherwise.
    throw mapStripeError(error);
  }

  if (setupIntent.status === 'succeeded') return;

  const requiresAction = setupIntent.status === 'requires_action';
  const browserStep = requiresAction && userId && setupIntent.client_secret;
  // Logged (not silent) so the frequency of requires_action is observable. Ids
  // only: the client secret is the browser's credential for the step.
  logger.warn('Card validation did not succeed', {
    customerId,
    setupIntentId: setupIntent.id,
    setupIntentStatus: setupIntent.status,
    requiresAction,
    handedToBrowser: Boolean(browserStep),
  });
  if (browserStep) {
    // Kept: the browser authenticates this SetupIntent and the second call
    // subscribes its customer. No subscription exists, so the caller may free
    // its checkout lock for the round trip. An operator who abandons the step
    // leaves this customer with no subscription; nothing bills it.
    throw new HttpsError('failed-precondition', CARD_AUTHENTICATION_REQUIRED_MESSAGE, {
      reason: CARD_AUTHENTICATION_REASON,
      setupIntentId: setupIntent.id,
      clientSecret: setupIntent.client_secret,
    });
  }
  await discardUnvalidatedCustomer(client, customerId);
  throw new HttpsError(
    'failed-precondition',
    requiresAction ? CARD_REQUIRES_ACTION_MESSAGE : CARD_UNUSABLE_MESSAGE,
  );
};
