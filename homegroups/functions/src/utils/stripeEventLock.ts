import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import { db } from "./firebase";

/** gRPC ALREADY_EXISTS, as thrown by DocumentReference.create(). */
const ALREADY_EXISTS = 6;

/**
 * How old a "processing" lock must be before another delivery may take it
 * over: the webhook's 60-second timeout plus a margin of the same. An
 * attempt that crashed or timed out never marks its lock processed.
 */
export const STALE_LOCK_MS = 2 * 60 * 1000;

/**
 * - "claimed": this delivery holds the lock and must process the event;
 * - "processed": an earlier delivery finished it (answer 200);
 * - "in-progress": another delivery is working on it (answer non-2xx, so
 *   Stripe retries later; a 2xx would stop it retrying for good).
 */
export type EventClaim = "claimed" | "processed" | "in-progress";

/**
 * Claims processed_stripe_events/{eventId} for this delivery. A stale
 * "processing" lock is reclaimed with an update-time precondition, so only
 * one of several retries takes it, and the event is processed again.
 * Handlers that move money must be safe to re-run: the donation credit
 * writes its income record with create(), and a referral reward claims its
 * referral before calling Stripe. Notifications (payment failed,
 * subscription ended, trial ending) may be sent twice after a crash; that
 * is accepted.
 */
export async function claimStripeEvent(
  eventId: string,
  eventType: string,
): Promise<EventClaim> {
  const ref = db.collection("processed_stripe_events").doc(eventId);
  const lock = {
    eventType,
    processedAt: admin.firestore.FieldValue.serverTimestamp(),
    status: "processing",
  };
  try {
    await ref.create(lock);
    return "claimed";
  } catch (error: unknown) {
    if ((error as { code?: unknown })?.code !== ALREADY_EXISTS) {
      // Firestore unavailable: proceed and risk a duplicate rather than
      // drop the event.
      logger.warn("Could not claim the Stripe event lock, proceeding", {
        eventType,
      });
      return "claimed";
    }
  }

  const snapshot = await ref.get();
  if (!snapshot.exists) {
    // Released between create() and get(): let Stripe retry cleanly.
    return "in-progress";
  }
  const data = snapshot.data();
  if (data?.status !== "processing") {
    return "processed";
  }
  const claimedAt = data.processedAt?.toMillis?.();
  const age = admin.firestore.Timestamp.now().toMillis() - claimedAt;
  if (typeof claimedAt === "number" && age < STALE_LOCK_MS) {
    return "in-progress";
  }
  try {
    await ref.update(
      { ...lock, reclaimed: true },
      { lastUpdateTime: snapshot.updateTime },
    );
  } catch {
    // Another delivery reclaimed it first.
    return "in-progress";
  }
  logger.warn("Reclaimed a stale Stripe event lock", { eventType });
  return "claimed";
}
