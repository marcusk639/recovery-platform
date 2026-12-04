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
 * Events can arrive late, be retried or run out of order, so one transaction
 * per event reads the users docs holding its tokens now and decides from
 * them, never from the event alone:
 * - the claiming doc must still hold the token (it may have logged out since,
 *   or a later registration elsewhere already took it);
 * - a holder that registered a token after this event keeps it: that may be
 *   its own later registration of this token, whose event then takes the
 *   token off this account. When the holder added a token is
 *   `messagingTokenAddedAt`, which the app stamps with the server's time on
 *   every add (the rules refuse a stamp later than the server's time; an
 *   older one or none only weakens the writer's own doc) and the server's removals
 *   leave alone, so an unrelated write to the doc doesn't count. A doc
 *   without it (app builds from before it) falls back to its updateTime.
 * All reads come before any write, and each holder is rewritten once,
 * without every claimed token it held, from the copy read in the
 * transaction, so a concurrent change to it retries the transaction.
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

function addedAtMs(holder: FirebaseFirestore.QueryDocumentSnapshot): number | undefined {
  const stamp = holder.data().messagingTokenAddedAt as { toMillis?: () => number } | undefined;
  if (stamp && typeof stamp.toMillis === 'function') return stamp.toMillis();
  return holder.updateTime?.toMillis();
}

interface Outcome {
  notHeld: number;
  releasedFrom: string[];
  keptNewer: string[];
}

async function claimAll(
  db: Firestore,
  uid: string,
  tokens: string[],
  eventTimeMs: number,
): Promise<Outcome> {
  const users = db.collection('users');
  return db.runTransaction(async (tx) => {
    const snapshots = [];
    for (const token of tokens) {
      snapshots.push(await tx.get(users.where('messagingToken', 'array-contains', token)));
    }
    const strip = new Map<
      string,
      { holder: FirebaseFirestore.QueryDocumentSnapshot; tokens: Set<string> }
    >();
    const outcome: Outcome = { notHeld: 0, releasedFrom: [], keptNewer: [] };
    snapshots.forEach((holders, i) => {
      if (!holders.docs.some((d) => d.id === uid)) {
        outcome.notHeld += 1;
        return;
      }
      for (const holder of holders.docs) {
        if (holder.id === uid) continue;
        const addedAt = addedAtMs(holder);
        if (typeof addedAt === 'number' && addedAt > eventTimeMs) {
          if (!outcome.keptNewer.includes(holder.id)) outcome.keptNewer.push(holder.id);
          continue;
        }
        const entry = strip.get(holder.id) ?? { holder, tokens: new Set<string>() };
        entry.tokens.add(tokens[i]);
        strip.set(holder.id, entry);
      }
    });
    for (const [id, { holder, tokens: claimed }] of strip) {
      const remaining = tokenList(holder.data()).filter((t) => !claimed.has(t));
      tx.update(holder.ref, { messagingToken: remaining });
      outcome.releasedFrom.push(id);
    }
    return outcome;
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
  const { notHeld, releasedFrom, keptNewer } = await claimAll(
    db,
    uid,
    tokens.slice(0, MAX_TOKENS_PER_EVENT),
    eventTimeMs,
  );
  if (notHeld > 0) logger.info('push_token_claim.not_held', { uid });
  if (releasedFrom.length > 0) logger.info('push_token_claim.released', { uid, releasedFrom });
  // Expected when two accounts register close together; persistent ones
  // would mean a stale token is being kept on an account.
  if (keptNewer.length > 0) logger.warn('push_token_claim.kept_newer', { uid, keptNewer });
}
