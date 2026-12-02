import { redactText } from './sentry/scrub';

/**
 * Sanitized view of a Stripe error for logging. Stripe error objects can embed the
 * PaymentMethod (billing_details name/email, card last4), so never log the raw
 * object — the cross-product PII rule forbids it. Type/code/decline_code/request id
 * are the diagnostic content and carry no PII.
 */
export const describeStripeError = (error: unknown) => {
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
 * describeStripeError plus the message and stack, for a failure someone has to
 * diagnose (a type alone doesn't say which call failed or why). Both are
 * redacted (util/sentry/scrub.ts): a Stripe message can quote a request
 * parameter, such as "Invalid email address: …".
 */
export const stripeErrorLogFields = (error: unknown) => {
  const e = error as { message?: unknown; stack?: unknown };
  return {
    ...describeStripeError(error),
    errorMessage: redactText(typeof e?.message === 'string' ? e.message : String(error)),
    stack: typeof e?.stack === 'string' ? redactText(e.stack) : undefined,
  };
};
