/**
 * The steps behind stripeConnectReauth (http/stripeConnect.ts, S12): turning a
 * refresh token into the account it grants, and creating the next Account Link.
 */
import * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { consumeConnectRefreshToken, type ConnectRefreshGrant } from './connectRefreshTokens';
import { isHouseAdmin, type HouseAdminFields } from './houseAuth';

export const LINK_EXPIRED = 'This setup link has expired.';

export type ResolvedGrant =
  { grant: ConnectRefreshGrant } | { refuse: { status: number; heading: string; reason: string } };

/**
 * The account the token grants, or the status and page to refuse with. The
 * house must still hold that account (not disconnected or replaced since), and
 * whoever started setup must still be a house admin.
 */
export async function resolveGrant(token: string): Promise<ResolvedGrant> {
  const grant = await consumeConnectRefreshToken(token);
  if (!grant) {
    return { refuse: { status: 410, heading: LINK_EXPIRED, reason: 'token' } };
  }
  const snap = await admin.firestore().collection('houses').doc(grant.houseId).get();
  const house = snap.exists
    ? (snap.data() as HouseAdminFields & { stripeAccountId?: string })
    : undefined;
  if (!house || house.stripeAccountId !== grant.stripeAccountId) {
    return { refuse: { status: 410, heading: LINK_EXPIRED, reason: 'account' } };
  }
  if (!isHouseAdmin(grant.issuedBy, house)) {
    return {
      refuse: {
        status: 403,
        heading: 'Only house admins can set up Stripe.',
        reason: 'not_admin',
      },
    };
  }
  return { grant };
}

/** Stripe errors worth one more try: network, rate limit, Stripe's own 5xx. */
export function isTransientStripeError(err: unknown): boolean {
  const e = err as { type?: unknown; statusCode?: unknown } | null;
  if (
    e?.type === 'StripeConnectionError' ||
    e?.type === 'StripeAPIError' ||
    e?.type === 'StripeRateLimitError'
  ) {
    return true;
  }
  return typeof e?.statusCode === 'number' && (e.statusCode === 429 || e.statusCode >= 500);
}

/**
 * The token is already spent when this runs, so a transient Stripe failure is
 * retried once before the operator is sent back to the app. Creating a second
 * Account Link is harmless: only the one we redirect to is ever visited.
 */
export async function createLinkRetryingOnce(
  stripe: Stripe,
  params: Stripe.AccountLinkCreateParams,
): Promise<Stripe.AccountLink> {
  try {
    return await stripe.accountLinks.create(params);
  } catch (err) {
    if (!isTransientStripeError(err)) throw err;
    return stripe.accountLinks.create(params);
  }
}
