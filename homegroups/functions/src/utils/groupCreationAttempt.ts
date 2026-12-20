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
      /**
       * A cleanup may be canceling the recorded objects ('cleaning'):
       * never reuse them, but keep their record until settled.
       */
      startOver?: boolean;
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
        activeAt: now,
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
    // A cleanup that died part-way may have canceled the recorded
    // subscription: start over, without reusing it. The recorded customer is
    // still deleted as an orphan once this call has its own, which cancels
    // whatever is left on it. The record itself stays until then.
    const startOver = held.status === 'cleaning';
    tx.update(ref, {
      leaseId: lease.leaseId,
      leaseAt: now,
      activeAt: now,
      // 'cleaning' stays until this call records a subscription of its own
      // (recordOnLease), so no later resume reuses one a stalled cleanup may
      // still cancel. Anything else, including a stale 'complete' whose group
      // is gone, is pending again and loses its TTL expiry.
      ...(startOver ? {} : { status: 'pending', expireAt: admin.firestore.FieldValue.delete() }),
    });
    logger.info(`Resuming abandoned creation attempt for group ${ref.id}`);
    return {
      kind: 'claimed',
      lease,
      customerId: held.customerId,
      subscriptionId: held.subscriptionId,
      startOver,
    };
  });
}

/**
 * What a lease check saw: whether this call still holds the attempt. `failed`:
 * the check itself errored, so the call stops, and ends its lease.
 */
export type LeaseCheck = {
  held: boolean;
  reservation?: FirebaseFirestore.DocumentData;
  failed?: boolean;
};

/**
 * Runs `write` on the reservation only while this call still holds it, and
 * says whether it did. A failed check counts as not held: the caller stops.
 */
async function whileLeased(lease: Lease, write?: (tx: Transaction) => void): Promise<LeaseCheck> {
  try {
    return await db.runTransaction(async (tx) => {
      const snap = await tx.get(lease.ref);
      const reservation = snap.data();
      const held = reservation?.leaseId === lease.leaseId;
      if (held && write) {
        write(tx);
      }
      return { held, reservation };
    });
  } catch (error) {
    logger.warn(`Could not check the lease on ${lease.ref.path}`, error);
    return { held: false, failed: true };
  }
}

/** A renewal: the lease restarts now, and the attempt counts as active. */
const renewal = () => {
  const now = admin.firestore.Timestamp.now();
  return { leaseAt: now, activeAt: now };
};

/** Whether this call still holds its attempt (always true without one). */
export async function holdsLease(lease: Lease | null): Promise<LeaseCheck> {
  return lease ? whileLeased(lease) : { held: true };
}

/**
 * Renews the lease if this call still holds it, and says whether it does.
 * Every Stripe cancel or delete on an attempt comes right after one
 * (renew-then-mutate): the full lease then lies ahead, far longer than the
 * request, so no other call can take the attempt over and start relying on
 * what is being canceled. If not held, the caller yields instead.
 */
export async function renewLease(lease: Lease | null): Promise<LeaseCheck> {
  return lease ? whileLeased(lease, (tx) => tx.update(lease.ref, renewal())) : { held: true };
}

/**
 * Records Stripe IDs on the reservation as soon as Stripe returns them, so a
 * retry that resumes an abandoned attempt can reuse them. Doubles as the
 * lease check: if another call took the attempt over, nothing is written and
 * the caller must stop and clean up what is its own.
 */
export async function recordOnLease(
  lease: Lease | null,
  fields: { customerId?: string; subscriptionId?: string },
): Promise<LeaseCheck> {
  return lease
    ? whileLeased(lease, (tx) =>
        tx.update(lease.ref, {
          ...fields,
          ...renewal(),
          // This call's own subscription now carries the attempt.
          ...(fields.subscriptionId ? { status: 'pending' } : {}),
        }),
      )
    : { held: true };
}

/** Frees the attempt for an immediate retry after a clean failure. */
export async function releaseLease(lease: Lease | null): Promise<void> {
  if (lease) {
    await whileLeased(lease, (tx) => tx.delete(lease.ref));
  }
}

/**
 * Ends this call's lease at once while keeping the reservation (and the
 * Stripe IDs on it): the call has returned, so a retry may resume it now
 * instead of waiting out the lease. activeAt is left alone, so the cleanup
 * job still waits its full hour from the call's last activity.
 */
export async function expireLease(lease: Lease | null): Promise<void> {
  if (lease) {
    await whileLeased(lease, (tx) => tx.update(lease.ref, { leaseAt: admin.firestore.Timestamp.fromMillis(0) }));
  }
}

/** How long a completed reservation is kept: the TTL policy reads expireAt. */
export const COMPLETED_TTL_MS = 30 * 24 * 60 * 60 * 1000;
