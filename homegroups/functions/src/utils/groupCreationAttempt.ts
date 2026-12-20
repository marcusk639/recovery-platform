import { createHash, randomUUID } from 'crypto';
import * as admin from 'firebase-admin';
import { HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import type { DocumentReference, Transaction } from 'firebase-admin/firestore';
import { db } from './firebase';
import type { HomeGroup } from '../entities/Group';

/**
 * Replay safety for createGroupWithSubscription. The mobile app sends one
 * attemptId per pending group creation and reuses it on every retry, across
 * app restarts. The group's document ID is derived from (caller, attemptId),
 * so a replay finds the group the first call created instead of making
 * another. Before any Stripe call, a call reserves the attempt with a lease
 * in groupCreationAttempts/{groupId} (server-only; rules deny all clients):
 * a second call waits while the lease is live and resumes it once stale,
 * reusing the Stripe objects recorded on it. Older app builds send no
 * attemptId and keep the per-request behavior.
 */

const ATTEMPT_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const ATTEMPTS = 'groupCreationAttempts';

/**
 * How long a reservation's lease lasts. Past the function's 120 s timeout,
 * with margin: by then the call that holds it is gone.
 */
export const LEASE_MS = 180_000;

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

/** The callable's answer for a group an earlier call already created. */
export function replayOf(groupId: string, group: HomeGroup) {
  return {
    success: true,
    groupId,
    subscriptionId: group.stripeSubscriptionId,
    subscriptionStatus: group.subscriptionStatus,
    group,
    replayed: true,
  };
}

/** Refuses an attempt group the caller does not administer. */
export function refuseForeign(group: HomeGroup | undefined, userId: string): void {
  if (!group?.admins?.includes(userId)) {
    throw new HttpsError('already-exists', 'This group creation attempt was already used.');
  }
}

/** The lease this call holds on its attempt's reservation. */
export type Lease = { ref: DocumentReference; leaseId: string };

export type AttemptClaim =
  | { kind: 'replay'; result: ReturnType<typeof replayOf> }
  | {
      kind: 'claimed';
      lease: Lease;
      /** Recorded by an abandoned earlier call, for reuse. */
      customerId?: string;
      subscriptionId?: string;
    };

/**
 * Replays a created group, or takes the attempt's lease: a new reservation,
 * or a stale one an abandoned call left. A live lease means another call is
 * still working, so this one stops before touching Stripe.
 */
export async function claimAttempt(
  groupRef: DocumentReference,
  userId: string,
): Promise<AttemptClaim> {
  const ref = db.collection(ATTEMPTS).doc(groupRef.id);
  return db.runTransaction(async (tx) => {
    const groupSnap = await tx.get(groupRef);
    if (groupSnap.exists) {
      const group = groupSnap.data() as HomeGroup;
      refuseForeign(group, userId);
      logger.info(`Group creation attempt replayed for group ${groupRef.id}`);
      return { kind: 'replay', result: replayOf(groupRef.id, group) };
    }
    const reservation = await tx.get(ref);
    const now = admin.firestore.Timestamp.now();
    const lease = { ref, leaseId: randomUUID() };
    if (!reservation.exists) {
      tx.create(ref, {
        uid: userId,
        status: 'pending',
        leaseId: lease.leaseId,
        createdAt: now,
        leaseAt: now,
      });
      return { kind: 'claimed', lease };
    }
    const held = reservation.data()!;
    if (held.uid !== userId) {
      throw new HttpsError('already-exists', 'Attempt belongs to another user.');
    }
    if (now.toMillis() - held.leaseAt.toMillis() < LEASE_MS) {
      throw new HttpsError(
        'aborted',
        'Your group is still being created. Please try again in a moment.',
      );
    }
    tx.update(ref, { leaseId: lease.leaseId, leaseAt: now });
    logger.info(`Resuming abandoned creation attempt for group ${ref.id}`);
    return {
      kind: 'claimed',
      lease,
      customerId: held.customerId,
      subscriptionId: held.subscriptionId,
    };
  });
}

/** Runs `write` on the reservation only while this call still holds it. */
async function whileLeased(
  lease: Lease,
  write: (tx: Transaction) => void,
): Promise<void> {
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(lease.ref);
    if (snap.exists && snap.data()!.leaseId === lease.leaseId) {
      write(tx);
    }
  });
}

/**
 * Records Stripe IDs on the reservation as soon as Stripe returns them, so a
 * retry that resumes an abandoned attempt can reuse them. Best-effort: a
 * failed write only costs that reuse.
 */
export async function recordOnLease(
  lease: Lease | null,
  fields: { customerId?: string; subscriptionId?: string },
): Promise<void> {
  if (!lease) {
    return;
  }
  try {
    await whileLeased(lease, (tx) => tx.update(lease.ref, fields));
  } catch (error) {
    logger.warn(`Could not record Stripe IDs on ${lease.ref.path}`, error);
  }
}

/** Frees the attempt for an immediate retry after a clean failure. */
export async function releaseLease(lease: Lease | null): Promise<void> {
  if (!lease) {
    return;
  }
  try {
    await whileLeased(lease, (tx) => tx.delete(lease.ref));
  } catch (error) {
    logger.warn(`Could not release ${lease.ref.path}`, error);
  }
}
