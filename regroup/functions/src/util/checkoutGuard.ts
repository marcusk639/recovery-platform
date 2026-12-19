import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { ratsFirestore, userCollection } from '../api/firestore';
import type { HouseType, TierKey } from '../config';
import { isTierAvailableForSale } from './tierPricing';
import { liveClaims, type Claims } from './houseRoleStore';
import { LOCKED_CREATE_START_MS } from './checkoutTiming';

/**
 * createOperatorSubscription's guard against billing an account twice (launch
 * item M9). Web checkout runs for a brand-new account and, while signed in, for
 * an existing account that never had a plan. The callable is reachable directly,
 * so the server decides, from the stored user record and never from client data,
 * whether this account may start a NEW Stripe subscription:
 *
 * - any live or restartable subscription is refused: Stripe would bill both;
 * - a canceled or incomplete_expired tier plan Reactivate can restart is
 *   refused too: a new checkout would hand a returning operator a second free
 *   trial (incomplete_expired is a 3-D Secure restart that was never paid;
 *   owner decision on #352: "Send them to Reactivate");
 * - one Reactivate can't restart (legacy tier-less, or a tier no longer for
 *   sale) is allowed: checkout is the only route back;
 * - a resident or staff account is refused: the app routes it by that role, so
 *   it could never use the plan it paid for. The role comes from the account's
 *   live custom claims as well as the users doc: the doc's isGuest/isAdmin/
 *   isSuperAdmin are client-writable (firestore.rules users block), so a
 *   resident could clear them, but not the claims (decision D1a).
 *
 * The check and a short checkout lock are one transaction, so two concurrent
 * calls (two tabs, or two plans, whose Stripe idempotency keys differ) cannot
 * both pass. A successful checkout clears the lock, because
 * writeOperatorSubscription replaces subscriptionMetadata; a failed one
 * releases it; a crashed one expires.
 */

// Pure data, apart so modules that only report a refusal (api/checkoutCardSetup)
// don't load Firestore.
export { CHECKOUT_REFUSAL_MESSAGES, type CheckoutRefusal } from './checkoutRefusals';
import { CHECKOUT_REFUSAL_MESSAGES, type CheckoutRefusal } from './checkoutRefusals';

/** Longer than the callable's 60s timeout, so a live checkout always holds it. */
export const CHECKOUT_LOCK_MS = 2 * 60 * 1000;

type StoredUser = {
  isGuest?: unknown;
  isAdmin?: unknown;
  isSuperAdmin?: unknown;
  subscriptionMetadata?: {
    status?: unknown;
    subscriptionId?: unknown;
    tier?: unknown;
    houseType?: unknown;
    checkoutStartedAt?: unknown;
  } | null;
};

const nonEmpty = (v: unknown): boolean => typeof v === 'string' && v !== '';

/**
 * Ended statuses Reactivate restarts (a new subscription on the stored plan,
 * no trial). Stripe can't resume either, so nothing of the old one bills.
 */
export const REACTIVATABLE_STATUSES: ReadonlySet<string> = new Set(['canceled', 'incomplete_expired']);

/** Whether Reactivate could restart this stored plan: a tier still on sale. */
export const storedTierOnSale = (houseType: unknown, tier: unknown): boolean => {
  if (!nonEmpty(houseType) || !nonEmpty(tier)) return false;
  try {
    return isTierAvailableForSale(houseType as HouseType, tier as TierKey);
  } catch {
    return false; // a tier no longer defined
  }
};

/** Whether a claim's house map (or legacy array) names any house. */
const holdsAnyHouse = (claims: Claims, role: 'admin' | 'superAdmin' | 'guest'): boolean => {
  const v = claims?.[role];
  if (Array.isArray(v)) return v.length > 0;
  return !!v && typeof v === 'object' && Object.values(v).some((held) => held === true);
};

/**
 * A resident, or staff who owns no house, by either source. The claims can't
 * be cleared by the client; the doc flags are kept because the app routes by
 * them, so an account they mark as a resident could not use a plan either.
 */
const residentOrStaff = (user: StoredUser, claims: Claims): boolean =>
  user.isGuest === true ||
  (user.isAdmin === true && user.isSuperAdmin !== true) ||
  holdsAnyHouse(claims, 'guest') ||
  (holdsAnyHouse(claims, 'admin') && !holdsAnyHouse(claims, 'superAdmin'));

/**
 * Why this stored user may not start a new subscription now, or null.
 * `claims`: the account's live custom claims (liveClaims), never client data.
 */
export function checkoutRefusal(
  user: StoredUser | null | undefined,
  now: number,
  claims?: Claims,
): CheckoutRefusal | null {
  if (!user) return 'no-account';
  const meta = user.subscriptionMetadata ?? {};
  const status = typeof meta.status === 'string' ? meta.status : '';
  if (REACTIVATABLE_STATUSES.has(status)) {
    // Reactivate restarts these with no new trial: canceled, and
    // incomplete_expired (Reactivate charges at once, so a 3-D Secure restart
    // never paid ends there; checkout's trial plan never does). When Reactivate
    // can't (a legacy plan with no tier, or a tier no longer for sale),
    // checkout is the way back: refusing would leave no route to a plan.
    if (nonEmpty(meta.tier) && storedTierOnSale(meta.houseType, meta.tier)) return 'plan-ended';
  } else if (status !== '' || nonEmpty(meta.subscriptionId)) {
    // Any other recorded status (active, trialing, cancelling, past_due, unpaid,
    // incomplete, pending, paused, ...) or a stored subscription id: a Stripe
    // subscription may still be billing. A live status with no id is a broken
    // record, refused for the same reason.
    return 'plan-exists';
  }
  if (residentOrStaff(user, claims)) return 'not-operator-account';
  if (lockHeld(meta.checkoutStartedAt, now)) return 'checkout-in-progress';
  return null;
}

const lockHeld = (startedAt: unknown, now: number): boolean =>
  typeof startedAt === 'number' && startedAt > 0 && now - startedAt < CHECKOUT_LOCK_MS;

/** The record a checkout found, which a reversed checkout puts back. */
type RecordBeforeCheckout = {
  subscriptionMetadata: Record<string, unknown> | null;
  potentialSuperAdmin: boolean;
};

export type CheckoutClaim = { uid: string; startedAt: number; before?: RecordBeforeCheckout };

/**
 * Checks the stored user and, if checkout may go ahead, takes the lock. Throws
 * failed-precondition with `details.reason` (a CheckoutRefusal) when it may not;
 * the web reads the reason to link the operator to their account page.
 */
export async function claimCheckout(uid: string, now: number = Date.now()): Promise<CheckoutClaim> {
  const ref = userCollection.doc(uid);
  // The Auth record's claims, not the caller's ID token, which keeps a claim
  // granted or revoked in the last hour out of date. A failed read throws
  // before the lock is taken (the callable reports it as internal).
  const claims = await liveClaims(uid);
  return ratsFirestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const refusal = checkoutRefusal(snap.exists ? snap.data() : null, now, claims);
    if (refusal) {
      logger.info('Checkout refused', { userId: uid, reason: refusal });
      throw new HttpsError('failed-precondition', CHECKOUT_REFUSAL_MESSAGES[refusal], {
        reason: refusal,
      });
    }
    const stored = snap.data()?.subscriptionMetadata;
    // A doc with no metadata yet gets a whole one, so no partial map lacks houses.
    tx.update(
      ref,
      stored
        ? { 'subscriptionMetadata.checkoutStartedAt': now }
        : { subscriptionMetadata: { status: '', houses: {}, checkoutStartedAt: now } },
    );
    const before = {
      subscriptionMetadata: stored ? { ...stored } : null,
      potentialSuperAdmin: snap.data()?.potentialSuperAdmin === true,
    };
    return { uid, startedAt: now, before };
  });
}

/**
 * Reactivate's half of the lock. Restarting an ended plan creates a new Stripe
 * subscription too, so it takes the same lock as checkout: a Reactivate and a
 * checkout, or two Reactivates, for one account can't both create one. The
 * callable checks the plan itself (tier still for sale, sales switch); this
 * re-reads the status in the transaction, so a plan restarted meanwhile is
 * refused. A successful Reactivate clears the lock with the new record.
 */
export async function claimReactivation(
  uid: string,
  now: number = Date.now(),
): Promise<CheckoutClaim> {
  const ref = userCollection.doc(uid);
  return ratsFirestore.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const meta = (snap.exists ? snap.data()?.subscriptionMetadata : null) ?? {};
    let refusal: CheckoutRefusal | null = null;
    if (!REACTIVATABLE_STATUSES.has(meta.status)) refusal = 'plan-exists';
    else if (lockHeld(meta.checkoutStartedAt, now)) refusal = 'checkout-in-progress';
    if (refusal) {
      logger.info('Reactivate refused', { userId: uid, reason: refusal });
      throw new HttpsError('failed-precondition', CHECKOUT_REFUSAL_MESSAGES[refusal], {
        reason: refusal,
      });
    }
    tx.update(ref, { 'subscriptionMetadata.checkoutStartedAt': now });
    return { uid, startedAt: now };
  });
}

/**
 * Releases a lock this checkout took, so the operator can retry at once (a
 * declined card, say). Only its own lock; never throws, since the checkout's
 * own error is the one to report, and the lock expires anyway.
 */
export async function releaseCheckout(claim: CheckoutClaim): Promise<void> {
  const ref = userCollection.doc(claim.uid);
  try {
    await ratsFirestore.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.data()?.subscriptionMetadata?.checkoutStartedAt !== claim.startedAt) return;
      tx.update(ref, { 'subscriptionMetadata.checkoutStartedAt': 0 });
    });
  } catch (error) {
    logger.warn('Checkout lock not released; it expires on its own', {
      userId: claim.uid,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export { CALLABLE_TIMEOUT_MS } from './checkoutTiming';

/**
 * Throws unless this checkout still holds its lock and is early enough for its
 * create to end inside the callable (LOCKED_CREATE_START_MS, util/
 * checkoutTiming); run just before Stripe creates the subscription. The
 * callable's timeout doesn't stop its code, so a slow checkout can resume
 * after its lock expired and a retry took it over. Each attempt has its own
 * Stripe keys, so without this both would create a subscription. A refused
 * attempt stops before Stripe; a passing one's create (one bounded try, api/
 * stripe lockedCreate) is over before the callable times out, over a minute
 * before anyone can take the lock over. The time is read after the lock check.
 */
export async function assertCheckoutHeld(claim: CheckoutClaim, now?: number): Promise<void> {
  const ref = userCollection.doc(claim.uid);
  const held = await ratsFirestore.runTransaction(
    async (tx) =>
      (await tx.get(ref)).data()?.subscriptionMetadata?.checkoutStartedAt === claim.startedAt,
  );
  const at = now ?? Date.now();
  if (held && at - claim.startedAt < LOCKED_CREATE_START_MS) return;
  logger.warn('Checkout outlived its lock; stopped before Stripe created a subscription', {
    userId: claim.uid,
  });
  throw new HttpsError('aborted', CHECKOUT_REFUSAL_MESSAGES['checkout-in-progress']);
}

/**
 * After a reversed checkout (its subscription cancelled in Stripe), puts back
 * the record the checkout replaced, so the operator can retry as they are told.
 * writeOperatorSubscription may already have written the cancelled plan; left
 * there, every retry is refused as plan-exists, and the subscription.deleted
 * webhook can't repair it: it finds a subscription only through its
 * subscriptions doc, which was never written. Only a record that still names
 * the cancelled subscription is restored (the stored houses map is kept: it is
 * the property-cap count); otherwise this frees the lock as releaseCheckout
 * does. Never throws: the reversal's own error is the one to report.
 */
export async function restoreReversedCheckout(
  claim: CheckoutClaim,
  subscriptionId: string,
): Promise<void> {
  const ref = userCollection.doc(claim.uid);
  try {
    await ratsFirestore.runTransaction(async (tx) => {
      const meta = (await tx.get(ref)).data()?.subscriptionMetadata;
      if (claim.before && meta?.subscriptionId === subscriptionId) {
        tx.update(ref, {
          subscriptionMetadata: {
            ...(claim.before.subscriptionMetadata ?? { status: '' }),
            houses: meta.houses ?? {},
            checkoutStartedAt: 0,
          },
          potentialSuperAdmin: claim.before.potentialSuperAdmin,
        });
      } else if (meta?.checkoutStartedAt === claim.startedAt) {
        tx.update(ref, { 'subscriptionMetadata.checkoutStartedAt': 0 });
      }
    });
  } catch (error) {
    logger.error('Reversed checkout left its record in place: restore it by hand', {
      userId: claim.uid,
      subscriptionId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
