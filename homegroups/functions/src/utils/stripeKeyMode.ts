export type StripeKeyMode = 'live' | 'test';

/** Live or test, read from a Stripe API key's prefix (sk_, rk_ or pk_). */
export function stripeKeyMode(key: string | undefined): StripeKeyMode | undefined {
  const match = /^(?:sk|rk|pk)_(live|test)_/.exec(key ?? '');
  return match ? (match[1] as StripeKeyMode) : undefined;
}

/**
 * The functions emulator must never charge real cards: refuse a live key
 * there, however it got into .secret.local.
 */
export function assertNotLiveInEmulator(
  key: string | undefined,
  env: Record<string, string | undefined> = process.env,
): void {
  if (env.FUNCTIONS_EMULATOR === 'true' && stripeKeyMode(key) === 'live') {
    throw new Error(
      'Refusing to use a live Stripe key in the functions emulator. Put a test or sandbox key in .secret.local.',
    );
  }
}

/**
 * The publishable key clients should initialise Stripe with. A PaymentIntent
 * made with a live secret key can't be confirmed with a test publishable key
 * (or the reverse), so a mode mismatch is a configuration error.
 */
export function matchingPublishableKey(
  secretKey: string | undefined,
  publishableKey: string | undefined,
): string {
  const secretMode = stripeKeyMode(secretKey);
  const publishableMode = publishableKey?.startsWith('pk_')
    ? stripeKeyMode(publishableKey)
    : undefined;
  if (!secretMode || !publishableMode || !publishableKey) {
    throw new Error('Stripe secret or publishable key is not configured.');
  }
  if (secretMode !== publishableMode) {
    throw new Error(
      `Stripe publishable key is ${publishableMode} mode but the secret key is ${secretMode} mode.`,
    );
  }
  return publishableKey;
}
