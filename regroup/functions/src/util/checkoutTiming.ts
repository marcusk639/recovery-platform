/**
 * Timing of a subscription create made under the checkout lock
 * (util/checkoutGuard, api/stripe lockedCreate). Kept apart so both can read it
 * without api/stripe loading Firestore.
 *
 * The lock lasts CHECKOUT_LOCK_MS (120 s), and a retry may take it over once
 * it expires, with its own Stripe idempotency key. The create must therefore
 * be over well before then. It must also be over while the callable is still
 * running: past the callable's timeout Cloud Run throttles the instance's CPU,
 * so a create sent then can stall and go out late, beside the retry's. So
 * assertCheckoutHeld admits a create only up to LOCKED_CREATE_START_MS after
 * the lock was taken, and the create gets one try of at most
 * LOCKED_CREATE_TIMEOUT_MS (no SDK retries: their Retry-After waits are
 * unbounded per request), ending a margin before the callable's timeout.
 */

/** The callables' timeout: the v2 default, as no options override it. */
export const CALLABLE_TIMEOUT_MS = 60 * 1000;

/** One try of a subscription create under the lock (api/stripe lockedCreate). */
export const LOCKED_CREATE_TIMEOUT_MS = 20 * 1000;

/** Slack for the steps around the create (the Firestore check, the response). */
const LOCKED_CREATE_MARGIN_MS = 5 * 1000;

/** The latest a create may start after the lock was taken (35 s). */
export const LOCKED_CREATE_START_MS =
  CALLABLE_TIMEOUT_MS - LOCKED_CREATE_TIMEOUT_MS - LOCKED_CREATE_MARGIN_MS;
