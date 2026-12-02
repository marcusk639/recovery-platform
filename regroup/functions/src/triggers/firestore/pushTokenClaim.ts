import { onDocumentWritten } from '../../util/sentry/firestore';
import { logger } from 'firebase-functions';
import { ratsFirestore } from '../../api/firestore';
import { addedPushTokens, claimPushTokens } from '../../users/pushTokenClaims';
import { eventAgeMinutes, isStaleEvent } from '../../util/eventAge';

/**
 * When a users/{uid} write adds an FCM token, takes that token off the other
 * users docs that hold it (the logic is in users/pushTokenClaims.ts), so a token left on
 * an account by an offline logout stops delivering that account's pushes to
 * the next person signed in on the device (M8). Does nothing for writes that
 * add no token.
 *
 * Idempotent, so the trigger retries on failure, but stops retrying an event
 * older than RETRY_CUTOFF_MS (util/eventAge).
 */
export const onUserPushTokenClaim = onDocumentWritten(
  { document: 'users/{userId}', retry: true },
  async (event) => {
    const added = addedPushTokens(event.data?.before?.data(), event.data?.after?.data());
    if (added.length === 0) return;
    const uid = event.params.userId;
    if (isStaleEvent(event.time)) {
      // Given up: the old account keeps the token until a send to it fails
      // (pruned in util/notifications.ts) or the token is registered again.
      logger.error('push_token_claim.stale_event', {
        uid,
        ageMinutes: eventAgeMinutes(event.time),
      });
      return;
    }
    // The event time orders this registration against the others; without
    // one, guessing could take the token off a later registration.
    const at = event.time ? Date.parse(event.time) : NaN;
    if (Number.isNaN(at)) {
      logger.error('push_token_claim.no_event_time', { uid });
      return;
    }
    await claimPushTokens(ratsFirestore, uid, added, at);
  },
);
