import { randomUUID } from 'crypto';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';
import type { DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { db } from '../../utils/firebase';
import { stripe } from '../../utils/stripe';
import { ATTEMPTS } from '../../utils/groupCreationAttempt';
import { STRIPE_LIMITS } from '../../utils/groupCreationStripe';

/**
 * Settles create-group attempts nobody finished: pending for over an hour
 * with no group (the app was abandoned after a failure that kept the
 * reservation, e.g. a cancel or a customer deletion that failed). Cancels the
 * subscription and deletes the customer recorded on each, tolerating ones
 * already gone, then deletes the reservation. Completed reservations are not
 * touched; a Firestore TTL policy on `expireAt` removes them after 30 days.
 */

export const ABANDONED_AFTER_MS = 60 * 60 * 1000;
const PER_RUN = 100;

const isMissing = (error: unknown) => {
  const { code, statusCode } = (error ?? {}) as { code?: unknown; statusCode?: unknown };
  return code === 'resource_missing' || statusCode === 404;
};

/** Statuses that will never bill again. */
const ENDED = new Set(['canceled', 'incomplete_expired']);

async function cancelUnlessEnded(subscriptionId: string): Promise<void> {
  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId, STRIPE_LIMITS);
    if (ENDED.has(subscription.status)) {
      return;
    }
  } catch (error) {
    if (isMissing(error)) return;
    throw error;
  }
  await stripe.subscriptions.cancel(subscriptionId, STRIPE_LIMITS);
}

async function deleteIfPresent(customerId: string): Promise<void> {
  try {
    await stripe.customers.del(customerId, STRIPE_LIMITS);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

/**
 * Takes the attempt's lease for the cleanup, re-checking it is still
 * abandoned, so a user's retry cannot resume it (and reuse a subscription
 * being canceled) meanwhile: that retry is told the group is still being
 * created, and later finds the attempt gone and starts afresh.
 */
async function claimAbandoned(
  ref: DocumentReference,
  leaseId: string,
): Promise<DocumentData | null> {
  return db.runTransaction(async (tx) => {
    const reservation = (await tx.get(ref)).data();
    const group = await tx.get(db.collection('groups').doc(ref.id));
    const cutoff = Date.now() - ABANDONED_AFTER_MS;
    if (
      !reservation ||
      reservation.status !== 'pending' ||
      reservation.leaseAt.toMillis() >= cutoff ||
      group.exists
    ) {
      return null;
    }
    tx.update(ref, { leaseId, leaseAt: admin.firestore.Timestamp.now() });
    return reservation;
  });
}

async function cleanUp(ref: DocumentReference): Promise<boolean> {
  const leaseId = `cleanup-${randomUUID()}`;
  const reservation = await claimAbandoned(ref, leaseId);
  if (!reservation) {
    return false;
  }
  const { subscriptionId, customerId } = reservation;
  try {
    if (subscriptionId) await cancelUnlessEnded(subscriptionId);
    if (customerId) await deleteIfPresent(customerId);
  } catch (error) {
    // Kept with a fresh lease: retried in an hour.
    logger.error('Group creation cleanup failed; a subscription may bill without a group', {
      reservation: ref.id,
      subscriptionId,
      customerId,
      error,
    });
    return false;
  }
  await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).data()?.leaseId === leaseId) tx.delete(ref);
  });
  logger.info(`Cleaned up abandoned group creation attempt ${ref.id}`);
  return true;
}

/** One cleanup pass; returns how many attempts it settled. */
export async function cleanupAbandonedGroupCreations(): Promise<number> {
  const cutoff = admin.firestore.Timestamp.fromMillis(Date.now() - ABANDONED_AFTER_MS);
  const snapshot = await db
    .collection(ATTEMPTS)
    .where('status', '==', 'pending')
    .where('leaseAt', '<', cutoff)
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
