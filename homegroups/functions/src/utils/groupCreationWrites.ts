import * as admin from 'firebase-admin';
import * as logger from 'firebase-functions/logger';
import type { DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { db } from './firebase';
import { productIdGroup } from './stripe';
import { COMPLETED_TTL_MS, type Lease } from './groupCreationAttempt';
import type { GroupBilling } from './groupCreationStripe';
import type { HomeGroup } from '../entities/Group';

/**
 * The Firestore side of createGroupWithSubscription. Everything a new group
 * needs is written in ONE transaction, so a group is never saved half-built.
 * For an attempt, that transaction is fenced: it writes only while this call
 * holds the attempt's lease and the group does not exist yet.
 */

const SERVICE_POSITIONS = [
  { name: 'Treasurer', description: "Manages the group's finances and treasury" },
  { name: 'Secretary', description: 'Handles group records and communications' },
];

/** gRPC codes after which a commit may still have been applied. */
const MAYBE_APPLIED = new Set<unknown>([2, 4, 14, 'unknown', 'deadline-exceeded', 'unavailable']);
const DOC_ID = /^[A-Za-z0-9_-]{1,128}$/;

type SaveArgs = {
  groupRef: DocumentReference;
  userId: string;
  userData: Record<string, any>;
  groupData: Record<string, unknown>;
  meetings: Record<string, unknown>[];
  /** The client's meeting IDs, by position: trusted only for takeover. */
  clientMeetingIds: unknown[];
  memberCount: number;
  billing: GroupBilling;
  lease: Lease | null;
};

export type SaveOutcome =
  | { kind: 'saved'; group: Partial<HomeGroup> }
  /** Another call holds the attempt now, or saved its group. */
  | { kind: 'fenced'; group?: HomeGroup; reservation?: DocumentData }
  | { kind: 'absent'; error: unknown }
  | { kind: 'unknown'; error: unknown };

function groupDoc(args: SaveArgs): Partial<HomeGroup> {
  const { groupRef, userId, billing } = args;
  const serverNow = admin.firestore.FieldValue.serverTimestamp();
  return {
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
}

/**
 * The document each meeting is written to. A client ID is used only to link
 * an unclaimed directory meeting ("Create Group" from the meeting finder):
 * it exists, has no group and was added by the system. Any other client ID
 * is ignored, so a caller cannot overwrite another group's meeting.
 */
async function meetingRefs(
  tx: Transaction,
  args: SaveArgs,
  fresh: DocumentReference[],
): Promise<DocumentReference[]> {
  const taken = new Set<string>();
  const refs: DocumentReference[] = [];
  for (const id of args.clientMeetingIds) {
    if (typeof id === 'string' && DOC_ID.test(id) && !taken.has(id)) {
      const ref = db.collection('meetings').doc(id);
      const existing = (await tx.get(ref)).data();
      if (existing && !existing.groupId && existing.addedBy === 'system') {
        taken.add(id);
        refs.push(ref);
        continue;
      }
    }
    refs.push(fresh[refs.length]);
  }
  return refs;
}

function writeGroup(
  tx: Transaction,
  args: SaveArgs,
  group: Partial<HomeGroup>,
  meetings: DocumentReference[],
  positions: DocumentReference[],
) {
  const { groupRef, userId, userData, lease } = args;
  const serverNow = admin.firestore.FieldValue.serverTimestamp();
  if (lease) {
    tx.create(groupRef, group);
  } else {
    tx.set(groupRef, group);
  }
  tx.set(db.collection('members').doc(`${groupRef.id}_${userId}`), {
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
  args.meetings.forEach((meeting, i) =>
    tx.set(meetings[i], {
      ...meeting,
      id: meetings[i].id,
      groupId: groupRef.id,
      createdAt: serverNow,
      updatedAt: serverNow,
    }),
  );
  const now = admin.firestore.Timestamp.now();
  for (const [i, position] of SERVICE_POSITIONS.entries()) {
    tx.set(positions[i], {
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
    tx.set(
      lease.ref,
      {
        status: 'complete',
        customerId: args.billing.customerId,
        subscriptionId: args.billing.subscriptionId,
        completedAt: now,
        expireAt: admin.firestore.Timestamp.fromMillis(now.toMillis() + COMPLETED_TTL_MS),
      },
      { merge: true },
    );
  }
}

/**
 * Saves the group, its creator's member doc, meetings, Treasurer and
 * Secretary positions and, for an attempt, the completed reservation, in one
 * fenced transaction. A commit error does not say whether the write landed,
 * so the group is read back: holding this call's subscription it is saved;
 * holding another it was saved by another call; missing after an error that
 * may follow an applied commit, or unreadable, the outcome is unknown.
 */
export async function saveGroup(args: SaveArgs): Promise<SaveOutcome> {
  const { groupRef, lease } = args;
  const group = groupDoc(args);
  // IDs fixed once per call, outside the transaction function: the SDK may
  // run that function again (after DEADLINE_EXCEEDED, UNAVAILABLE...), and a
  // rerun must write the same documents, never a second set.
  const freshMeetings = args.meetings.map(() => db.collection('meetings').doc());
  const positions = SERVICE_POSITIONS.map(() => groupRef.collection('servicePositions').doc());
  try {
    return await db.runTransaction(async (tx): Promise<SaveOutcome> => {
      const existing = await tx.get(groupRef);
      const reservation = lease ? (await tx.get(lease.ref)).data() : undefined;
      const meetings = await meetingRefs(tx, args, freshMeetings);
      if (existing.exists && existing.data()?.stripeSubscriptionId === args.billing.subscriptionId) {
        // A rerun of this transaction after its commit applied: ours.
        return { kind: 'saved', group };
      }
      if (lease && (existing.exists || reservation?.leaseId !== lease.leaseId)) {
        return { kind: 'fenced', group: existing.data() as HomeGroup | undefined, reservation };
      }
      writeGroup(tx, args, group, meetings, positions);
      return { kind: 'saved', group };
    });
  } catch (error) {
    let snap;
    try {
      snap = await groupRef.get();
    } catch (readError) {
      logger.warn(`Could not read group ${groupRef.id} after a failed commit`, readError);
      return { kind: 'unknown', error };
    }
    if (!snap.exists) {
      const code = (error as { code?: unknown })?.code;
      return MAYBE_APPLIED.has(code) ? { kind: 'unknown', error } : { kind: 'absent', error };
    }
    const saved = snap.data() as HomeGroup;
    if (saved.stripeSubscriptionId === args.billing.subscriptionId) {
      logger.warn(`Commit of group ${groupRef.id} reported an error but was saved`, error);
      return { kind: 'saved', group };
    }
    return { kind: 'fenced', group: saved };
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
