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
 * token is taken off every other users doc that holds it.
 *
 * Ordering: `pushTokenClaims/{sha256(token)}` (server-only; the rules' default
 * deny) records which account claimed the token and the time of the write
 * that claimed it. Events can arrive late or out of order, so an event older
 * than the stored claim changes nothing: the later registration keeps the
 * token. The record stores a hash, never the token.
 *
 * Each token is one transaction: it reads the claim and the users docs that
 * hold the token, then writes the claim and each other holder's list without
 * the token (from the copy read in the transaction, so a concurrent change to
 * that list retries it). Idempotent: a redelivery finds no other holder.
 * A legacy single-string `messagingToken` is not matched (array-contains).
 * Logs ids and counts only, never a token or its hash.
 */
import { createHash } from 'crypto';
import { logger } from 'firebase-functions';

type Firestore = FirebaseFirestore.Firestore;
type Data = Record<string, unknown>;

export const PUSH_TOKEN_CLAIMS = 'pushTokenClaims';
/** A users write adds one token per device; more is not a real device. */
export const MAX_TOKENS_PER_EVENT = 10;
/** Claims only order events, which stop retrying after hours (util/eventAge). */
const CLAIM_TTL_MS = 30 * 24 * 60 * 60 * 1000;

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

export function pushTokenClaimId(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Claims one token for uid; returns the ids of the docs it was taken off, or null if superseded. */
async function claimOne(
  db: Firestore,
  uid: string,
  token: string,
  claimedAtMs: number,
): Promise<string[] | null> {
  const claimRef = db.collection(PUSH_TOKEN_CLAIMS).doc(pushTokenClaimId(token));
  const holdersQuery = db.collection('users').where('messagingToken', 'array-contains', token);
  return db.runTransaction(async (tx) => {
    const claim = await tx.get(claimRef);
    const storedAt = claim.data()?.claimedAtMs;
    if (typeof storedAt === 'number' && storedAt > claimedAtMs) return null;
    const holders = await tx.get(holdersQuery);
    tx.set(claimRef, {
      uid,
      claimedAtMs,
      expireAt: new Date(Date.now() + CLAIM_TTL_MS),
    });
    const released: string[] = [];
    for (const holder of holders.docs) {
      if (holder.id === uid) continue;
      const remaining = tokenList(holder.data()).filter((t) => t !== token);
      tx.update(holder.ref, { messagingToken: remaining });
      released.push(holder.id);
    }
    return released;
  });
}

/**
 * Takes each token off every users doc but uid's, unless a later write has
 * claimed it. A failure propagates so the event retries.
 */
export async function claimPushTokens(
  db: Firestore,
  uid: string,
  tokens: string[],
  claimedAtMs: number,
): Promise<void> {
  if (tokens.length > MAX_TOKENS_PER_EVENT) {
    logger.warn('push_token_claim.truncated', { uid, added: tokens.length });
  }
  for (const token of tokens.slice(0, MAX_TOKENS_PER_EVENT)) {
    const released = await claimOne(db, uid, token, claimedAtMs);
    if (released === null) {
      logger.info('push_token_claim.superseded', { uid });
    } else if (released.length > 0) {
      logger.info('push_token_claim.released', { uid, releasedFrom: released });
    }
  }
}
