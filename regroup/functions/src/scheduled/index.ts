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
// SCHEDULED WEEKLY TRANSFERS (consolidated)
// ============================================================================
// Runs every Sunday at 08:00 UTC (guarantees that every North American local
// midnight has already passed, including PST standard time). A single
// function iterates all supported
// timezones and calls transferStats() for each. Houses are filtered by their
// `timezone` column inside transferStats, so each pass only processes the
// houses belonging to that timezone. The final pass (FALLBACK_TIMEZONE = null)
// processes houses that have no timezone set at all.
//
// Why one function instead of five:
//   - Each v2 function consumes Cloud Run CPU quota as maxInstances * cpu.
//     Collapsing 5 → 1 reclaims quota headroom.
//   - There is no public API contract for scheduler function names.
//   - transferStats is idempotent per-house, so sequential per-timezone
//     execution is safe.
//
// Trade-off: the week-boundary now moves to 08:00 UTC Sunday (the schedule
// below) for all timezones, instead of local midnight. This is acceptable because the
// currentWeek/previousWeek data model is not tied to the exact clock moment.
// ============================================================================

export const weeklyTransfers = onSchedule(
  { schedule: "0 8 * * 0", timeZone: "UTC" },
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
export * from "./abandonedCheckoutSweep";
export * from "./disputeEvidence";
export * from "./refundPaybackRetry";
