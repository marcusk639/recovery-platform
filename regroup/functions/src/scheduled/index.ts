/**
 * Scheduled Cloud Functions (v2).
 *
 * Migrated from firebase-functions v1 pubsub.schedule().timeZone().onRun()
 * to firebase-functions/v2/scheduler onSchedule().
 *
 * v1 → v2 mapping:
 *   functions.pubsub.schedule(cron).timeZone(tz).onRun(async (context) => {})
 *   → onSchedule({ schedule: cron, timeZone: tz }, async (event) => {})
 *
 * The `event` parameter replaces `context`. The handler bodies live in sibling modules.
 */

import { onSchedule } from "../util/sentry/scheduler";
import { runDisputeUpdates } from "./disputeUpdates";
import { runWeeklyTransfers } from "./weeklyTransfers";
import { runWarmWebsite } from "./warmWebsite";

// ============================================================================
// updateDisputes
// ============================================================================
// Runs daily at 2 AM UTC; see runDisputeUpdates. No explicit timezone was set
// in the v1 definition — UTC is preserved here.
// ============================================================================

export const updateDisputes = onSchedule(
  { schedule: "0 2 * * *" },
  async (_event) => {
    await runDisputeUpdates();
  }
);

// ============================================================================
// weeklyTransfers: every active resident's week summary, idle weeks included
// ============================================================================
// Runs every Sunday at 08:00 UTC: Saturday 20:00 to Sunday 22:00 in every zone
// from UTC-12 to UTC+14, so always inside the same Monday-to-Sunday week. See
// runWeeklyTransfers: it recomputes each active resident's summary for that
// week in the house's own zone, so a resident who logged nothing gets an
// all-zero week. Nothing retries a failed run; `npm run weekly:summaries --
// --at <time in the missed week> --apply` fills it later. The name predates this
// (it used to "transfer" week stats); keeping it keeps the deployed function
// and its scheduler job.
// ============================================================================

export const weeklyTransfers = onSchedule(
  { schedule: "0 8 * * 0", timeZone: "UTC", timeoutSeconds: 540 },
  async (event) => {
    await runWeeklyTransfers(
      event.scheduleTime ? new Date(event.scheduleTime) : undefined
    );
  }
);

// ============================================================================
// warmWebsite
// ============================================================================
// Logs a line every 5 minutes and makes no outbound call (see
// runWarmWebsite): it warms only its own Cloud Run service, not the web app
// or its ssr function. A no-op kept for now; a deletion candidate.
// ============================================================================

export const warmWebsite = onSchedule(
  { schedule: "every 5 minutes" },
  async (_event) => {
    await runWarmWebsite();
  }
);

export * from "./officerTermReminder";
export * from "./overdueRentNotification";
export * from "./scheduledRentCollection";
export * from "./rentChargeJob";
export * from "./demoAccountRestore";
export * from "./houseListingGrace";
export * from "./houseOccupancySweep";
export * from "./abandonedCheckoutSweep";
export * from "./disputeEvidence";
export * from "./refundPaybackRetry";
