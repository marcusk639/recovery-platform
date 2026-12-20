import { HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import type { DocumentData, DocumentReference } from 'firebase-admin/firestore';
import { refuseForeign, replayOf } from './groupCreationAttempt';
import {
  type OwnBilling,
  cancelWithRetry,
  deleteCustomerQuietly,
  isLive,
} from './groupCreationStripe';
import type { HomeGroup } from '../entities/Group';

/**
 * A call that lost its create-group attempt to another call: the lease was
 * taken over (this call outlived it), or the group was saved by the other
 * call. This call cleans up only what is its own and not recorded for the
 * call that took over, then answers with the saved group, and only if that
 * group's subscription is live.
 */

async function readGroup(groupRef: DocumentReference): Promise<HomeGroup | undefined> {
  try {
    const snap = await groupRef.get();
    return snap.exists ? (snap.data() as HomeGroup) : undefined;
  } catch (error) {
    logger.warn(`Could not read group ${groupRef.id} after losing its attempt`, error);
    return undefined;
  }
}

export async function yieldToWinner(
  groupRef: DocumentReference,
  userId: string,
  ours: OwnBilling,
  reservation: DocumentData | undefined,
  savedGroup?: HomeGroup,
) {
  const winner = savedGroup ?? (await readGroup(groupRef));
  // The call that took over reuses a subscription recorded on the
  // reservation; never cancel the one the group or that call depends on.
  const inUse = (id: string | undefined, groupField: string | undefined, recorded: unknown) =>
    !!id && (id === groupField || id === recorded);

  let canceled = true;
  if (
    ours.subscriptionId &&
    !inUse(ours.subscriptionId, winner?.stripeSubscriptionId, reservation?.subscriptionId)
  ) {
    canceled = await cancelWithRetry(ours.subscriptionId);
  }
  if (
    ours.createdCustomer &&
    ours.customerId &&
    !inUse(ours.customerId, winner?.stripeCustomerId, reservation?.customerId)
  ) {
    // Also cancels the subscription if the cancel above failed.
    await deleteCustomerQuietly(ours.customerId);
  }
  if (!canceled) {
    throw new HttpsError('internal', 'Failed to create group and subscription.');
  }
  if (!winner) {
    throw new HttpsError(
      'aborted',
      'Your group is still being created. Please try again in a moment.',
    );
  }
  refuseForeign(winner, userId);
  if (!(await isLive(winner.stripeSubscriptionId))) {
    logger.error('Group saved by a concurrent call has a subscription that is not live', {
      groupId: groupRef.id,
      subscriptionId: winner.stripeSubscriptionId,
    });
    throw new HttpsError('internal', 'Failed to create group and subscription.');
  }
  logger.warn(`Group ${groupRef.id} was saved by a concurrent call; returning it`);
  return replayOf(groupRef.id, winner);
}
