/**
 * Server backstop for push tokens left on an account after logout (M8).
 * Runs from the onUserPushTokenClaim trigger.
 *
 * An FCM token belongs to one app install, so it should sit on one users doc:
 * the account that registered it last on that device. The app's logout takes
 * the token off the leaving account and deletes it at FCM (mobile
 * services/pushTokenRelease.ts). Offline, neither lands: the token stays
 * valid, and the next person to sign in on the phone registers the same one
 * (Splash), so the old account's pushes, money pushes naming residents
 * included, reach them. So when a write adds a token to users/{uid}, the
 * token is taken off the other users docs that hold it.
 *
 * Events can arrive late, be retried or run out of order, so each token is
 * one transaction that reads the users docs holding it now and decides from
 * them, never from the event alone:
 * - the claiming doc must still hold the token (it may have logged out since,
 *   or a later registration elsewhere already took it);
 * - a holder whose doc was written after this event (updateTime > event time)
 *   is left alone: that write may be its own, later, registration of the
 *   token, whose event then takes the token off this account.
 * Each other holder's list is rewritten without the token from the copy read
 * in the transaction, so a concurrent change to it retries the transaction.
 * Idempotent: a redelivery finds no other holder. A legacy single-string
 * `messagingToken` is not matched (array-contains). Logs ids and counts
 * only, never a token.
 */
import { logger } from 'firebase-functions';

type Firestore = FirebaseFirestore.Firestore;
type Data = Record<string, unknown>;

/** A users write adds one token per device; more is not a real device. */
export const MAX_TOKENS_PER_EVENT = 5;

function tokenList(data: Data | undefined): string[] {
  const value = data?.messagingToken;
  if (!Array.isArray(value)) return [];
  return value.filter((t): t is string => typeof t === 'string' && t.length > 0);
}

/** The tokens a users write added, each once. */
export function addedPushTokens(before: Data | undefined, after: Data | undefined): string[] {
  const had = new Set(tokenList(before));
  return [...new Set(tokenList(after))].filter((t) => !had.has(t));
}

type Outcome =
  | { kind: 'not_held' }
  | { kind: 'claimed'; releasedFrom: string[]; keptNewer: string[] };

async function claimOne(
  db: Firestore,
  uid: string,
  token: string,
  eventTimeMs: number,
): Promise<Outcome> {
  const holdersQuery = db.collection('users').where('messagingToken', 'array-contains', token);
  return db.runTransaction(async (tx) => {
    const holders = await tx.get(holdersQuery);
    if (!holders.docs.some((d) => d.id === uid)) return { kind: 'not_held' };
    const releasedFrom: string[] = [];
    const keptNewer: string[] = [];
    for (const holder of holders.docs) {
      if (holder.id === uid) continue;
      const writtenAt = holder.updateTime?.toMillis();
      if (typeof writtenAt === 'number' && writtenAt > eventTimeMs) {
        keptNewer.push(holder.id);
        continue;
      }
      const remaining = tokenList(holder.data()).filter((t) => t !== token);
      tx.update(holder.ref, { messagingToken: remaining });
      releasedFrom.push(holder.id);
    }
    return { kind: 'claimed', releasedFrom, keptNewer };
  });
}

/**
 * Takes each token off the other users docs that hold it (see above). A
 * failure propagates so the event retries.
 */
export async function claimPushTokens(
  db: Firestore,
  uid: string,
  tokens: string[],
  eventTimeMs: number,
): Promise<void> {
  if (tokens.length > MAX_TOKENS_PER_EVENT) {
    logger.warn('push_token_claim.truncated', { uid, added: tokens.length });
  }
  for (const token of tokens.slice(0, MAX_TOKENS_PER_EVENT)) {
    const outcome = await claimOne(db, uid, token, eventTimeMs);
    if (outcome.kind === 'not_held') {
      logger.info('push_token_claim.not_held', { uid });
      continue;
    }
    const { releasedFrom, keptNewer } = outcome;
    if (releasedFrom.length > 0) logger.info('push_token_claim.released', { uid, releasedFrom });
    if (keptNewer.length > 0) logger.info('push_token_claim.kept_newer', { uid, keptNewer });
  }
}
