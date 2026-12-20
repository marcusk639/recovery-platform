import {
  onCall,
  CallableRequest,
  HttpsError,
} from "firebase-functions/v2/https";
import * as logger from "firebase-functions/logger";
import { z } from "zod";
import { db } from "../utils/firebase";
import { productIdGroup } from "../utils/stripe";
import { requireAuth, validateData } from "../utils/callableWrapper";
import { HomeGroup } from "../entities/Group";
import { MeetingDocument as Meeting } from "../entities/Meeting";
import { logFailure } from "../utils/logFailure";
import {
  type Lease,
  attemptGroupId,
  claimAttempt,
  expireLease,
  parseAttemptId,
  releaseLease,
  stripeKeyPrefix,
} from "../utils/groupCreationAttempt";
import {
  type GroupBilling,
  LeaseLost,
  SubscriptionOutcomeUnknown,
  cancelWithRetry,
  obtainBilling,
} from "../utils/groupCreationStripe";
import { yieldToWinner } from "../utils/groupCreationRace";
import { saveGroup, savedGroup } from "../utils/groupCreationWrites";

interface CreateGroupWithSubscriptionData {
  groupData: Partial<HomeGroup>;
  meetings: Meeting[];
  paymentMethodId?: string;
  /** One per mobile create-group wizard; absent from older app builds. */
  attemptId?: string;
}

// Allow-list of client-settable fields on group creation. Excludes the 11
// server-controlled fields (id, createdAt, updatedAt, admins, memberCount,
// stripeCustomerId, stripeSubscriptionId, subscriptionStatus,
// stripeSubscriptionItemId, stripePriceIdGroup, stripeProductIdGroup) and
// fields that shouldn't be client-settable at creation time regardless
// (isClaimed, pendingAdminRequests, treasury, meetings — meetings validated
// separately below).
const groupDataSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  location: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zip: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  foundedDate: z.string().optional(),
  placeName: z.string().optional(),
  type: z.string().optional(),
  publicProfileEnabled: z.boolean().optional(),
});

// Allow-list for each client-supplied meeting. Excludes the 4
// server-controlled fields (id, groupId, createdAt, updatedAt).
const meetingDataSchema = z.object({
  name: z.string().min(1),
  type: z.string(),
  day: z.string(),
  time: z.string(),
  country: z.string().optional(),
  street: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  zip: z.string().optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  location: z.string().optional(),
  online: z.boolean().optional(),
  link: z.string().nullable().optional(),
  onlineNotes: z.string().optional(),
  verified: z.boolean().optional(),
  addedBy: z.string().optional(),
  format: z.string().optional(),
  locationName: z.string().optional(),
  geohash: z.string().optional(),
  temporaryNotice: z.string().nullable().optional(),
  isCancelledTemporarily: z.boolean().optional(),
});

export const createGroupWithSubscription = onCall(
  {
    cpu: 0.5,
    memory: "512MiB",
    timeoutSeconds: 120,
    region: "us-central1",
  },
  async (request: CallableRequest<CreateGroupWithSubscriptionData>) => {
    const { groupData, meetings, paymentMethodId } = request.data;
    const userId = requireAuth(request);

    if (!groupData.name) {
      throw new HttpsError("invalid-argument", "Group name is required.");
    }
    if (!meetings || meetings.length === 0) {
      throw new HttpsError(
        "invalid-argument",
        "At least one meeting is required.",
      );
    }
    if (!paymentMethodId) {
      throw new HttpsError(
        "invalid-argument",
        "Payment method ID is required.",
      );
    }
    if (!productIdGroup) {
      throw new HttpsError(
        "failed-precondition",
        "Stripe product ID for groups is not configured.",
      );
    }

    const attemptId = parseAttemptId(request.data.attemptId);
    const validatedGroupData = validateData(groupDataSchema, groupData);
    const validatedMeetings = meetings.map((m) =>
      validateData(meetingDataSchema, m),
    );

    // The group ID seeds the Stripe idempotency keys and metadata. With an
    // attemptId it is derived from the attempt, so every retry of the attempt
    // lands on the same group, and the attempt is reserved before any Stripe
    // call (see groupCreationAttempt.ts).
    const groupRef = attemptId
      ? db.collection("groups").doc(attemptGroupId(userId, attemptId))
      : db.collection("groups").doc();
    const claim = attemptId ? await claimAttempt(groupRef, userId) : null;
    if (claim?.kind === "replay") {
      return claim.result;
    }
    const lease = claim?.lease ?? null;

    let billing: GroupBilling | undefined;
    // Cleared once the group's fate is settled: from then on the failure
    // path must not cancel the subscription or free the attempt.
    let compensable = true;
    try {
      const userSnap = await db.collection("users").doc(userId).get();
      const userData = userSnap.data();
      if (!userData?.email) {
        throw new HttpsError(
          "failed-precondition",
          "User email is required to create a Stripe customer.",
        );
      }

      billing = await obtainBilling({
        groupId: groupRef.id,
        userId,
        groupName: groupData.name,
        email: userData.email,
        paymentMethodId,
        stripeKey: stripeKeyPrefix(groupRef.id, paymentMethodId, attemptId),
        lease,
        recorded: {
          customerId: claim?.customerId,
          subscriptionId: claim?.subscriptionId,
        },
      });

      const outcome = await saveGroup({
        groupRef,
        userId,
        userData,
        groupData: validatedGroupData,
        meetings: validatedMeetings,
        clientMeetingIds: meetings.map((m) => m.id),
        // Flat-rate subscription; memberCount is only the initial count.
        memberCount: Math.max(1, groupData.memberCount || 1),
        billing,
        lease,
      });
      if (outcome.kind === "saved") {
        compensable = false;
        logger.info(
          `Group ${groupRef.id} created with ${meetings.length} meetings and its service positions`,
        );
        return {
          success: true,
          groupId: groupRef.id,
          subscriptionId: billing.subscriptionId,
          subscriptionStatus: billing.status,
          group: await savedGroup(groupRef, outcome.group),
        };
      }
      if (outcome.kind === "fenced") {
        compensable = false;
        return await yieldToWinner(
          groupRef,
          userId,
          billing,
          outcome.reservation,
          outcome.group,
        );
      }
      if (outcome.kind === "unknown" && lease) {
        // Neither cancel nor free the attempt: its reservation keeps the
        // subscription, so the retry replays the group or reuses it. The
        // lease ends now, so that retry need not wait for it.
        compensable = false;
        await expireLease(lease);
        throw new HttpsError(
          "unavailable",
          "Your group may still be being created. Please try again in a moment.",
        );
      }
      throw outcome.error;
    } catch (error) {
      if (error instanceof LeaseLost) {
        // Another call holds the attempt now: this one outlived its lease.
        return yieldToWinner(
          groupRef,
          userId,
          error.ours,
          error.check.reservation,
        );
      }
      if (!compensable) {
        throw error;
      }
      return failAttempt(error, {
        userId,
        billing,
        lease,
        keepsRecord:
          (!billing && !!claim?.subscriptionId) ||
          (error instanceof SubscriptionOutcomeUnknown &&
            !error.customerDeleted),
      });
    }
  },
);

/**
 * The failure path before the group was saved: cancels this call's
 * subscription (retrying) and frees the attempt for an immediate retry. If
 * the cancel fails, a subscription's outcome is unknown and its customer
 * could not be deleted, or an abandoned call's recorded subscription was
 * never confirmed dead, the reservation stays (scheduledGroupCreationCleanup
 * settles it if nobody retries) and the lease ends now, so a retry resumes
 * it at once and reuses what it recorded.
 */
async function failAttempt(
  error: unknown,
  ctx: {
    userId: string;
    billing: GroupBilling | undefined;
    lease: Lease | null;
    keepsRecord: boolean;
  },
): Promise<never> {
  const cause =
    error instanceof SubscriptionOutcomeUnknown ? error.reason : error;
  if (!(cause instanceof HttpsError)) {
    logFailure(
      `Error creating group with subscription for user ${ctx.userId}:`,
      cause,
    );
  }
  const canceled = ctx.billing
    ? await cancelWithRetry(ctx.billing.subscriptionId)
    : true;
  if (canceled && !ctx.keepsRecord) {
    await releaseLease(ctx.lease);
  } else {
    await expireLease(ctx.lease);
  }
  throw cause instanceof HttpsError
    ? cause
    : new HttpsError("internal", "Failed to create group and subscription.");
}
