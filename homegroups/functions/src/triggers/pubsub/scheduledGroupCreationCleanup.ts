import { randomUUID } from 'crypto';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';
import type { DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { db } from '../../utils/firebase';
import { stripe } from '../../utils/stripe';
import {
  ATTEMPTS,
  LEASE_MS,
  type Lease,
  releaseLease,
  renewLease,
} from '../../utils/groupCreationAttempt';
import {
  STRIPE_LIMITS,
  cancelWithRetry,
  isMissing,
  subscriptionEnded,
} from '../../utils/groupCreationStripe';

/**
 * Settles create-group attempts nobody finished: no activity (lease taken or
 * renewed) for over an hour, no group, and no live lease. The usual cause is
 * an app abandoned after a failure that kept the reservation (a cancel or a
 * customer deletion that failed). A call that fails ends its lease at once
 * but keeps `activeAt`, so the hour runs from its last activity.
 *
 * The job takes the attempt's lease and marks it `cleaning`, then renews and
 * re-checks the lease before each Stripe change (renew-then-mutate): a user
 * retry that took the attempt over is never undercut. A retry that resumes a
 * `cleaning` attempt whose job died starts over instead of reusing what was
 * recorded. Cancels the recorded subscription and deletes the recorded
 * customer (tolerating ones already gone), then deletes the reservation.
 * Completed reservations are left to a Firestore TTL policy on `expireAt`.
 */

export const ABANDONED_AFTER_MS = 60 * 60 * 1000;
const PER_RUN = 100;

async function deleteIfPresent(customerId: string): Promise<void> {
  try {
    await stripe.customers.del(customerId, STRIPE_LIMITS);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

/** Takes an abandoned attempt for the cleanup, re-checking it in the transaction. */
async function claimAbandoned(lease: Lease): Promise<DocumentData | null> {
  return db.runTransaction(async (tx) => {
    const reservation = (await tx.get(lease.ref)).data();
    const group = await tx.get(db.collection('groups').doc(lease.ref.id));
    const now = Date.now();
    if (
      !reservation ||
      !['pending', 'cleaning'].includes(reservation.status) ||
      reservation.activeAt.toMillis() >= now - ABANDONED_AFTER_MS ||
      reservation.leaseAt.toMillis() >= now - LEASE_MS ||
      group.exists
    ) {
      return null;
    }
    const at = admin.firestore.Timestamp.now();
    tx.update(lease.ref, { status: 'cleaning', leaseId: lease.leaseId, leaseAt: at, activeAt: at });
    return reservation;
  });
}

/** Stops the job unless it still holds the attempt; renews the lease if so. */
async function stillHeld(lease: Lease): Promise<boolean> {
  const { held } = await renewLease(lease);
  if (!held) {
    logger.info(`Group creation cleanup of ${lease.ref.id} stopped: the attempt was taken over`);
  }
  return held;
}

async function cleanUp(ref: DocumentReference): Promise<boolean> {
  const lease: Lease = { ref, leaseId: `cleanup-${randomUUID()}` };
  const reservation = await claimAbandoned(lease);
  if (!reservation) {
    return false;
  }
  const { subscriptionId, customerId } = reservation;
  try {
    if (subscriptionId && !(await subscriptionEnded(subscriptionId))) {
      // Renews before each try; one already canceled or gone counts.
      const result = await cancelWithRetry(subscriptionId, () => stillHeld(lease));
      if (result === 'fenced') return false;
      if (result === 'failed') throw new Error('Could not cancel the recorded subscription');
    }
    if (customerId) {
      if (!(await stillHeld(lease))) return false;
      await deleteIfPresent(customerId);
    }
  } catch (error) {
    // Kept as `cleaning`: retried once an hour has passed.
    logger.error('Group creation cleanup failed; a subscription may bill without a group', {
      reservation: ref.id,
      subscriptionId,
      customerId,
      error,
    });
    return false;
  }
  await releaseLease(lease);
  logger.info(`Cleaned up abandoned group creation attempt ${ref.id}`);
  return true;
}

/** One cleanup pass; returns how many attempts it settled. */
export async function cleanupAbandonedGroupCreations(): Promise<number> {
  const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - ABANDONED_AFTER_MS);
  const snapshot = await db
    .collection(ATTEMPTS)
    .where('status', 'in', ['pending', 'cleaning'])
    .where('activeAt', '<', cutoff)
    .limit(PER_RUN)
    .get();
  let cleaned = 0;
  for (const doc of snapshot.docs) {
    try {
      if (await cleanUp(doc.ref)) cleaned++;
    } catch (error) {
      logger.error('Group creation cleanup could not process an attempt', {
        reservation: doc.id,
        error,
      });
    }
  }
  logger.info(`Group creation cleanup: ${cleaned} of ${snapshot.size} abandoned attempts settled`);
  return cleaned;
}

export const scheduledGroupCreationCleanup = onSchedule(
  { schedule: '0 * * * *', timeZone: 'UTC', timeoutSeconds: 300 },
  async () => {
    await cleanupAbandonedGroupCreations();
  },
);
