import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';
import type { DocumentReference, WriteBatch } from 'firebase-admin/firestore';
import { db } from './firebase';
import { productIdGroup } from './stripe';
import type { Lease } from './groupCreationAttempt';
import type { GroupBilling } from './groupCreationStripe';
import type { HomeGroup } from '../entities/Group';

/**
 * The Firestore side of createGroupWithSubscription. Everything a new group
 * needs is written in ONE batch, so a group is never saved half-built and a
 * replay never finds a group without its positions.
 */

const SERVICE_POSITIONS = [
  { name: 'Treasurer', description: "Manages the group's finances and treasury" },
  { name: 'Secretary', description: 'Handles group records and communications' },
];

type BuildArgs = {
  groupRef: DocumentReference;
  userId: string;
  userData: Record<string, any>;
  groupData: Record<string, unknown>;
  meetings: Record<string, unknown>[];
  memberCount: number;
  billing: GroupBilling;
  /** Set for an attempt: the group is created, never overwritten. */
  lease: Lease | null;
};

/**
 * One batch: the group, its creator's member doc (so onMemberWrite syncs
 * claims), its meetings, its Treasurer and Secretary positions, and for an
 * attempt its completed reservation. Meeting IDs are always generated here:
 * a client-chosen ID would let a caller overwrite any meeting.
 */
export function buildGroupBatch(args: BuildArgs): {
  batch: WriteBatch;
  group: Partial<HomeGroup>;
} {
  const { groupRef, userId, userData, billing, lease } = args;
  const batch = db.batch();
  const serverNow = admin.firestore.FieldValue.serverTimestamp();
  const group: Partial<HomeGroup> = {
    ...args.groupData,
    id: groupRef.id,
    createdAt: serverNow,
    updatedAt: serverNow,
    admins: [userId], // Creator is the first admin
    memberCount: args.memberCount,
    stripeCustomerId: billing.customerId,
    stripeSubscriptionId: billing.subscriptionId,
    subscriptionStatus: billing.status,
    stripeSubscriptionItemId: billing.itemId,
    stripePriceIdGroup: billing.priceId,
    stripeProductIdGroup: productIdGroup,
  } as Partial<HomeGroup>;
  if (lease) {
    // create: a concurrent call that saved this attempt's group first makes
    // the batch fail instead of being overwritten.
    batch.create(groupRef, group);
  } else {
    batch.set(groupRef, group);
  }

  batch.set(db.collection('members').doc(`${groupRef.id}_${userId}`), {
    userId,
    groupId: groupRef.id,
    displayName: userData.displayName || 'Unknown User',
    email: userData.email || null,
    photoURL: userData.photoURL || null,
    isAdmin: true,
    isTreasurer: false,
    roles: ['admin'],
    joinedAt: serverNow,
    sobrietyDate: userData.sobrietyStartDate || null,
    showSobrietyDate: userData.showSobrietyDate ?? false,
    showPhoneNumber: userData.showPhoneNumber ?? false,
  });

  for (const meeting of args.meetings) {
    const meetingRef = db.collection('meetings').doc();
    batch.set(meetingRef, {
      ...meeting,
      id: meetingRef.id,
      groupId: groupRef.id,
      createdAt: serverNow,
      updatedAt: serverNow,
    });
  }

  const now = admin.firestore.Timestamp.now();
  for (const position of SERVICE_POSITIONS) {
    batch.set(groupRef.collection('servicePositions').doc(), {
      groupId: groupRef.id,
      ...position,
      commitmentLength: null,
      currentHolderId: null,
      currentHolderName: null,
      termStartDate: null,
      termEndDate: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  if (lease) {
    batch.set(
      lease.ref,
      {
        status: 'complete',
        customerId: billing.customerId,
        subscriptionId: billing.subscriptionId,
        completedAt: now,
      },
      { merge: true },
    );
  }
  return { batch, group };
}

export type CommitOutcome =
  | { kind: 'saved' }
  | { kind: 'lost'; winner: HomeGroup }
  | { kind: 'absent'; error: unknown }
  | { kind: 'unknown'; error: unknown };

/**
 * Commits the group batch. A commit error does not say whether the write
 * landed (a lost acknowledgement, or Firestore retrying its own commit into
 * ALREADY_EXISTS), so the group is read back: holding this call's
 * subscription it is saved; holding another it was saved by a concurrent
 * call; missing, nothing was written. If that read fails too, the outcome is
 * unknown.
 */
export async function commitGroupBatch(
  batch: WriteBatch,
  groupRef: DocumentReference,
  subscriptionId: string,
): Promise<CommitOutcome> {
  try {
    await batch.commit();
    return { kind: 'saved' };
  } catch (error) {
    let snap;
    try {
      snap = await groupRef.get();
    } catch (readError) {
      logger.warn(`Could not read group ${groupRef.id} after a failed commit`, readError);
      return { kind: 'unknown', error };
    }
    if (!snap.exists) {
      return { kind: 'absent', error };
    }
    const saved = snap.data() as HomeGroup;
    if (saved.stripeSubscriptionId === subscriptionId) {
      logger.warn(`Commit of group ${groupRef.id} reported an error but was saved`, error);
      return { kind: 'saved' };
    }
    return { kind: 'lost', winner: saved };
  }
}

/**
 * The saved group to return. Its read is not worth failing over: the group
 * is committed, so a failed read returns the data that was written.
 */
export async function savedGroup(
  groupRef: DocumentReference,
  built: Partial<HomeGroup>,
): Promise<HomeGroup> {
  try {
    const snap = await groupRef.get();
    if (snap.exists) {
      return snap.data() as HomeGroup;
    }
  } catch (error) {
    logger.warn(`Could not read back group ${groupRef.id}; returning written data`, error);
  }
  const now = admin.firestore.Timestamp.now();
  return { ...built, createdAt: now, updatedAt: now } as HomeGroup;
}
