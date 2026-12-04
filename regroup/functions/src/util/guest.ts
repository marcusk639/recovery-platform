// NO LONGER CALLED (2026-12): weeklyTransfers now recomputes week summaries
// (scheduled/weeklyTransfers.ts). Nothing reads what this module wrote (guest
// currentWeekId/currentWeekStartDate, house `health`). Delete it, with
// util/house.ts's health helpers and their tests, in an owner-made commit.
import { logger } from 'firebase-functions';
import {
  guestCollection,
  houseCollection,
  weekSummariesCollection,
  reportCollection,
  ratsFirestore,
} from '../api/firestore';
import { Guest, Guests } from '../entities/Guest';
import { House } from '../entities/House';
import { calculateWeeklyHealth } from './house';
import { buildWeekId, getCurrentWeekStart } from './week';
import { WEEKLY_TRANSFER_TIMEZONES } from './timezones';

// ---------------------------------------------------------------------------
// Retry configuration
// ---------------------------------------------------------------------------

const RETRY_CONFIG = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 10000,
};

interface TransferFailure {
  guestId: string;
  houseId: string;
  error: string;
  timestamp: string;
  attempts: number;
}

const failedTransfers: TransferFailure[] = [];
// Ids of houses whose processing threw during the last transferStats run.
const failedHouses: string[] = [];

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const getBackoffDelay = (attempt: number): number => {
  const delay = RETRY_CONFIG.baseDelayMs * Math.pow(2, attempt);
  return Math.min(delay, RETRY_CONFIG.maxDelayMs);
};

const isScheduledTimezone = (tz: unknown): boolean =>
  (WEEKLY_TRANSFER_TIMEZONES as readonly unknown[]).includes(tz);

// ---------------------------------------------------------------------------
// New normalized transfer — advances currentWeekId + currentWeekStartDate
// ---------------------------------------------------------------------------

/**
 * Advance a guest's week reference in a Firestore transaction.
 * Updates currentWeekId and currentWeekStartDate to point at the current week
 * (getCurrentWeekStart). A guest more than one week behind, because a weekly run
 * failed for them and isn't retried, or with no week date, lands on the current
 * week rather than one week on from where they were.
 * Pre-creates an empty week-summary document for the new week.
 */
export async function advanceGuestWeek(
  guestRef: FirebaseFirestore.DocumentReference,
  guest: Guest,
): Promise<Guest> {
  const currentWeekStart = guest.currentWeekStartDate;
  const currentMonday = getCurrentWeekStart();
  const nextWeekStart = currentMonday;
  const nextWeekId = buildWeekId(guest.id, nextWeekStart);
  const nextWeekEndDate = new Date(nextWeekStart + 'T00:00:00Z');
  nextWeekEndDate.setUTCDate(nextWeekEndDate.getUTCDate() + 6);
  const nextWeekEnd = nextWeekEndDate.toISOString().split('T')[0];

  const summaryRef = weekSummariesCollection.doc(nextWeekId);

  return ratsFirestore.runTransaction(async (transaction) => {
    const currentDoc = await transaction.get(guestRef);
    if (!currentDoc.exists) {
      throw new Error(`Guest ${guest.id} no longer exists`);
    }
    // Read before any write (transaction rule). The onActivityWritten trigger
    // may already have created and filled this week's summary.
    const summarySnap = await transaction.get(summaryRef);

    const currentGuest = currentDoc.data() as Guest;

    // Only advance if the week has actually ended
    if (currentGuest.currentWeekStartDate === currentMonday) {
      logger.info(`Guest ${guest.id} week is current, skipping`);
      return currentGuest;
    }

    // Update guest week reference
    transaction.update(guestRef, {
      currentWeekId: nextWeekId,
      currentWeekStartDate: nextWeekStart,
      lastUpdated: new Date().toISOString(),
    });

    // Pre-create an empty week-summary document for the new week, ONLY if it
    // does not exist. This used to be set(..., { merge: true }) with zeroed
    // stats, which wiped the numbers the onActivityWritten trigger had already
    // recorded for an in-progress week. The trigger owns the counts.
    if (!summarySnap.exists)
      transaction.set(summaryRef, {
        id: nextWeekId,
        guestId: guest.id,
        houseId: guest.houseId,
        startDate: nextWeekStart,
        endDate: nextWeekEnd,
        stats: {
          choresCompleted: 0,
          meetingsAttended: 0,
          hoursWorked: 0,
          medicationTaken: 0,
          primarySupporterMet: 0,
        },
        dailyStats: {},
        lastUpdated: new Date().toISOString(),
        activityCount: 0,
      });

    logger.info('Advanced guest week', {
      guestId: guest.id,
      from: currentWeekStart,
      to: nextWeekStart,
    });

    return {
      ...currentGuest,
      currentWeekId: nextWeekId,
      currentWeekStartDate: nextWeekStart,
    };
  });
}

// ---------------------------------------------------------------------------
// Per-guest transfer with retry
// ---------------------------------------------------------------------------

const transferGuestWeekWithRetry = async (
  guestDoc: FirebaseFirestore.QueryDocumentSnapshot,
  house: House,
): Promise<{ success: boolean; guest?: Guest; error?: string }> => {
  const guest = guestDoc.data() as Guest;

  for (let attempt = 0; attempt < RETRY_CONFIG.maxRetries; attempt++) {
    try {
      const updatedGuest = await advanceGuestWeek(guestDoc.ref, guest);
      return { success: true, guest: updatedGuest };
    } catch (error: any) {
      const isRetryable =
        error.code === 'aborted' ||
        error.code === 'unavailable' ||
        error.code === 'deadline-exceeded' ||
        error.message?.includes('contention') ||
        error.message?.includes('UNAVAILABLE');

      if (isRetryable && attempt < RETRY_CONFIG.maxRetries - 1) {
        const delay = getBackoffDelay(attempt);
        logger.warn(
          `Retrying transfer for guest ${guest.id} after ${delay}ms (attempt ${
            attempt + 1
          }/${RETRY_CONFIG.maxRetries})`,
          error.message,
        );
        await sleep(delay);
        continue;
      }

      const failure: TransferFailure = {
        guestId: guest.id,
        houseId: house.id,
        error: error.message || 'Unknown error',
        timestamp: new Date().toISOString(),
        attempts: attempt + 1,
      };
      failedTransfers.push(failure);

      logger.error(
        `Failed to transfer week for guest ${guest.id} after ${attempt + 1} attempts`,
        error,
      );

      return { success: false, error: error.message };
    }
  }

  return { success: false, error: 'Max retries exceeded' };
};

// ---------------------------------------------------------------------------
// Main transfer function — called by scheduled Cloud Functions
// ---------------------------------------------------------------------------

export const transferStats = async (
  context: unknown,
  timezone?: string | null,
  houseId?: string,
): Promise<Guests> => {
  logger.info('Starting weekly transfer...', { timezone, houseId });

  failedTransfers.length = 0;
  failedHouses.length = 0;

  let houseQuery: FirebaseFirestore.QuerySnapshot;
  const guests: Guests = {};
  const results = {
    totalGuests: 0,
    successfulTransfers: 0,
    skippedTransfers: 0,
    failedTransfers: 0,
  };

  try {
    if (houseId) {
      houseQuery = await houseCollection.where('id', '==', houseId).get();
    } else if (timezone) {
      houseQuery = await houseCollection.where('timezone', '==', timezone).get();
    } else {
      houseQuery = await houseCollection.get();
    }

    logger.info(`Found ${houseQuery.size} houses to process`);

    for (const houseDoc of houseQuery.docs) {
      const house = houseDoc.data() as House;

      // The fallback pass (no houseId, no timezone) takes every house no timezone
      // pass covers: those with no timezone, and those whose timezone has no pass of
      // its own, which would otherwise never roll over.
      if (!houseId && !timezone && isScheduledTimezone(house.timezone)) {
        continue;
      }

      logger.info(`Processing house: ${house.id}`);

      try {
        const guestQuery = await guestCollection
          .where('houseId', '==', house.id)
          .where('status', '==', 'active')
          .get();

        results.totalGuests += guestQuery.size;
        logger.info(`Found ${guestQuery.size} active guests in house ${house.id}`);

        // Update house health
        try {
          await calculateWeeklyHealth(guestQuery, house);
          await houseDoc.ref.update(JSON.parse(JSON.stringify(house)));
        } catch (healthError) {
          logger.warn(`Failed to update house health for ${house.id}`, healthError);
        }

        // Advance each guest's week reference
        for (const guestDoc of guestQuery.docs) {
          const result = await transferGuestWeekWithRetry(guestDoc, house);

          if (result.success) {
            if (result.guest) {
              guests[result.guest.id] = result.guest;
            }
            results.successfulTransfers++;
          } else {
            results.failedTransfers++;
          }
        }
      } catch (houseError) {
        logger.error(`Error processing house ${house.id}`, houseError);
        failedHouses.push(house.id);
      }
    }
  } catch (error) {
    logger.error('Critical error in transferStats', error);
    throw error;
  }

  logger.info('Weekly transfer completed', results);

  if (failedTransfers.length > 0) {
    logger.error(`${failedTransfers.length} guest transfers failed`, failedTransfers);
  }

  return guests;
};

export const getFailedTransfers = (): TransferFailure[] => {
  return [...failedTransfers];
};

export const getFailedHouses = (): string[] => {
  return [...failedHouses];
};
