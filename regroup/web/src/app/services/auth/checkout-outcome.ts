/**
 * What a failed checkout proves about Stripe, for a new signup's cleanup.
 *
 * createOperatorSubscription (regroup/functions/src/callable/subscriptions.ts)
 * refuses with these codes only before any subscription can exist: the
 * account checks (checkoutGuard), the schema, the sign-in, the card check and
 * 3-D Secure (failed-precondition), and a checkout that outlived its lock
 * (`aborted`, assertCheckoutHeld, before the create). Every other failure is
 * ambiguous: `internal` follows a Stripe timeout or 5xx after the create was
 * sent, or a subscription whose records weren't written; `deadline-exceeded`
 * and a dropped connection can leave the server still running. deleteAccount
 * cancels only a subscription the stored record names, so after one of those
 * the account must be kept: deleting it could leave a subscription billing a
 * deleted account, and a retry with the same email (a new uid) would make a
 * second one.
 */
const REFUSED_BEFORE_SUBSCRIPTION = [
  'failed-precondition',
  'invalid-argument',
  'aborted',
  'permission-denied',
  'unauthenticated',
];

/** True only for a callable error that proves no subscription was created. */
export function refusedBeforeSubscription(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  // Firebase 8 codes are bare ('internal'); later SDKs prefix them ('functions/internal').
  return (
    typeof code === 'string' &&
    REFUSED_BEFORE_SUBSCRIPTION.includes(code.replace(/^functions\//, ''))
  );
}

/** A failed new-signup checkout whose account was kept, signed in, for a retry. */
export type AccountKeptFailure = {
  code?: string;
  message?: string;
  details?: unknown;
  accountKept: true;
};

export function isAccountKept(error: unknown): error is AccountKeptFailure {
  return (
    !!error &&
    typeof error === 'object' &&
    (error as { accountKept?: unknown }).accountKept === true
  );
}
