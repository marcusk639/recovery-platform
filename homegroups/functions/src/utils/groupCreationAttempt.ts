import { createHash } from 'crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import type { DocumentReference } from 'firebase-admin/firestore';
import { stripe } from './stripe';
import { logFailure } from './logFailure';
import type { HomeGroup } from '../entities/Group';

/**
 * Replay safety for createGroupWithSubscription. The mobile app sends one
 * attemptId per create-group wizard and reuses it on every retry. The group's
 * document ID is derived from (caller, attemptId), so a replay of the same
 * attempt finds the group the first call created instead of making another.
 * Older app builds send no attemptId and keep the per-request behavior.
 */

const ATTEMPT_ID = /^[A-Za-z0-9_-]{8,64}$/;

/** The validated attemptId, or undefined for a client that sends none. */
export function parseAttemptId(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string' || !ATTEMPT_ID.test(raw)) {
    throw new HttpsError('invalid-argument', 'Invalid attemptId.');
  }
  return raw;
}

/**
 * The group document ID for one user's attempt. Hashing in the uid means no
 * caller can reach another user's attempt group, whatever ID they send.
 */
export function attemptGroupId(userId: string, attemptId: string): string {
  return createHash('sha256')
    .update(`create-group:${userId}:${attemptId}`)
    .digest('hex')
    .slice(0, 20);
}

/**
 * Prefix of the Stripe idempotency keys. With an attempt, the group ID is
 * stable across retries, so the payment method goes in too: each retry
 * creates a new payment method, and Stripe rejects a key reused with
 * different parameters (or replays a failed first try's cached error).
 */
export function stripeKeyPrefix(
  groupId: string,
  paymentMethodId: string,
  attemptId: string | undefined,
): string {
  return attemptId ? `grp-${groupId}-${paymentMethodId}` : `grp-${groupId}`;
}

function replayOf(groupId: string, group: HomeGroup) {
  return {
    success: true,
    groupId,
    subscriptionId: group.stripeSubscriptionId,
    subscriptionStatus: group.subscriptionStatus,
    group,
    replayed: true,
  };
}

function refuseForeign(group: HomeGroup | undefined, userId: string): void {
  if (!group?.admins?.includes(userId)) {
    throw new HttpsError('already-exists', 'This group creation attempt was already used.');
  }
}

/** The earlier result when this attempt already created its group. */
export async function findCreatedAttempt(groupRef: DocumentReference, userId: string) {
  const snap = await groupRef.get();
  if (!snap.exists) {
    return null;
  }
  const group = snap.data() as HomeGroup;
  refuseForeign(group, userId);
  logger.info(`Group creation attempt replayed for group ${groupRef.id}`);
  return replayOf(groupRef.id, group);
}

/** Firestore's gRPC ALREADY_EXISTS, raised by batch.create on a taken ID. */
export function isAlreadyExists(error: unknown): boolean {
  return (error as { code?: unknown })?.code === 6;
}

/**
 * A concurrent call for the same attempt committed the group first. Cancels
 * this call's subscription unless it is the very one the group holds (both
 * calls used the same payment method, so Stripe's idempotency key returned
 * the same subscription), then returns the group that won.
 */
export async function settleLostCreateRace(
  groupRef: DocumentReference,
  userId: string,
  ourSubscriptionId: string,
) {
  const snap = await groupRef.get();
  const winner = snap.exists ? (snap.data() as HomeGroup) : undefined;
  if (winner?.stripeSubscriptionId !== ourSubscriptionId) {
    try {
      await stripe.subscriptions.cancel(ourSubscriptionId);
      logger.warn(
        `Canceled duplicate subscription ${ourSubscriptionId}: group ${groupRef.id} was created by a concurrent call`,
      );
    } catch (cancelError) {
      logFailure(
        `Error canceling duplicate subscription ${ourSubscriptionId} for group ${groupRef.id}:`,
        cancelError,
      );
    }
  }
  refuseForeign(winner, userId);
  return replayOf(groupRef.id, winner as HomeGroup);
}
