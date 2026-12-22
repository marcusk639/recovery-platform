import { HttpsError } from 'firebase-functions/v2/https';
import * as logger from 'firebase-functions/logger';
import type { DocumentData, DocumentReference } from 'firebase-admin/firestore';
import {
  type Lease,
  expireLease,
  refuseForeign,
  releaseLease,
  renewLease,
  replayOf,
} from './groupCreationAttempt';
import { logFailure } from './logFailure';
import {
  type GroupBilling,
  type OwnBilling,
  SubscriptionOutcomeUnknown,
  cancelWithRetry,
  deleteCustomerQuietly,
  isLive,
} from './groupCreationStripe';
import type { HomeGroup } from '../entities/Group';

/**
 * The ways a createGroupWithSubscription call ends without saving its group.
 *
 * yieldToWinner: a call that lost its create-group attempt to another call: the lease was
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
    // No fence: this call no longer holds the attempt, and the ID is not
    // recorded for the call that does, so nobody can come to rely on it.
    canceled = (await cancelWithRetry(ours.subscriptionId)) === 'canceled';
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

export const MAY_STILL_BE_CREATED = 'Your group may still be being created. Please try again in a moment.';

/**
 * Stops without any Stripe change when this call cannot know who holds the
 * attempt (a lease check errored, or the attempt was taken over mid-cancel).
 * What it leaves behind stays traceable: a call records its customer before
 * creating any subscription, and a reservation that records a customer is
 * kept (never released) until someone deletes that customer, which cancels
 * any subscription on it. So a resume or scheduledGroupCreationCleanup
 * settles it. Its lease, if still its own, ends now.
 */
export async function stopUnsure(lease: Lease | null): Promise<never> {
  await expireLease(lease);
  throw new HttpsError('unavailable', MAY_STILL_BE_CREATED);
}

/**
 * The failure path before the group was saved: renews the lease, then
 * cancels this call's subscription (retrying) and frees the attempt for an
 * immediate retry. If the lease was taken over meanwhile, a resumed call may
 * have reused that subscription and saved the group with it, so this call
 * yields instead of canceling; if the renewal errored, it stops (stopUnsure).
 * The reservation stays, and the lease ends now so a retry resumes it at
 * once, when the cancel fails, when a subscription's outcome is unknown and
 * its customer could not be deleted, or when the attempt resumed recorded
 * IDs (keepsRecord): a recorded customer may carry a live subscription
 * nobody recorded. scheduledGroupCreationCleanup settles it if nobody
 * retries.
 */
export async function failAttempt(
  error: unknown,
  ctx: {
    groupRef: DocumentReference;
    userId: string;
    billing: GroupBilling | undefined;
    lease: Lease | null;
    keepsRecord: boolean;
  },
): Promise<ReturnType<typeof yieldToWinner>> {
  const cause = error instanceof SubscriptionOutcomeUnknown ? error.reason : error;
  if (!(cause instanceof HttpsError)) {
    logFailure(`Error creating group with subscription for user ${ctx.userId}:`, cause);
  }
  if (ctx.billing) {
    const check = await renewLease(ctx.lease);
    if (check.failed) {
      return stopUnsure(ctx.lease);
    }
    if (!check.held) {
      return yieldToWinner(ctx.groupRef, ctx.userId, ctx.billing, check.reservation);
    }
  }
  const { lease } = ctx;
  // Renewed before each try: a slow, retried cancel never runs on a lease
  // that may have lapsed and been taken over.
  const fence = lease ? async () => (await renewLease(lease)).held : undefined;
  const result = ctx.billing ? await cancelWithRetry(ctx.billing.subscriptionId, fence) : 'canceled';
  if (result === 'fenced') {
    // Taken over mid-cancel: the subscription is recorded for the call that
    // holds the attempt now. Leave it, and the reservation, to that call.
    return stopUnsure(lease);
  }
  if (result === 'canceled' && !ctx.keepsRecord) {
    await releaseLease(lease);
  } else {
    await expireLease(lease);
  }
  throw cause instanceof HttpsError
    ? cause
    : new HttpsError('internal', 'Failed to create group and subscription.');
}
