import { logger } from 'firebase-functions';
import { z } from 'zod';
import { onCall, HttpsError } from '../util/sentry/https';
import { enforceHouseEntitlement } from '../util/entitlement';
import { getHouse, houseCollection, ratsFirestore } from '../api/firestore';
import { holds, liveClaims } from '../util/houseRoleStore';
import { parseInput } from '../validation';
import { refuseDemoAccount } from '../util/demoAccount';

/** The pass threshold a vote doc gets when it has none (mobile calculateResult). */
export const DEFAULT_VOTE_THRESHOLD = 0.8;

/** The lowest threshold honoured: a simple majority of the ballots cast. */
export const MIN_VOTE_THRESHOLD = 0.5;

const closeOxfordVoteSchema = z.object({
  houseId: z.string().min(1),
  // A Firestore doc id, never a path.
  voteId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
});

/**
 * Whether a closed vote passed: at least one ballot, and the yes share of all
 * ballots (yes, no, abstain) at or above the vote's threshold. The rule mobile's
 * calculateResult uses for display, decided here once. The threshold is
 * written by the client that created the vote, so one outside (0, 1] falls
 * back to the default, and one below a simple majority is raised to it: a
 * minority never passes a vote. No quorum: the vote model has none (owner
 * question; a `quorum` field can be added later).
 */
export function votePassed(results: unknown, threshold: unknown): boolean {
  const counts = (results && typeof results === 'object' ? results : {}) as Record<string, unknown>;
  const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const total = Object.values(counts).reduce<number>((sum, v) => sum + count(v), 0);
  if (total === 0) return false;
  const stored =
    typeof threshold === 'number' && threshold > 0 && threshold <= 1
      ? threshold
      : DEFAULT_VOTE_THRESHOLD;
  return count(counts.yes) / total >= Math.max(stored, MIN_VOTE_THRESHOLD);
}

// ─────────────────────────────────────────────────────────────────────────────
// closeOxfordVote (XL-32, decision D22)
//
// Nothing closed a vote before: clients may not update vote docs (firestore.rules
// votes: `allow update: if false`) and no server path wrote closedAt or passed,
// so every vote stayed pending and the charter's democratic check never had
// data. A house admin (live admin or superAdmin claim, the same people the
// rules let create a vote) closes it here: one transaction refuses a vote
// already closed, then stamps closedAt and the server-computed passed.
// castOxfordVote refuses a closed vote. Officers are not trusted for this:
// their docs are client-writable.
// ─────────────────────────────────────────────────────────────────────────────
export const closeOxfordVote = onCall(async (request) => {
  refuseDemoAccount(request.auth);
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
  const uid = request.auth.uid;
  const { houseId, voteId } = parseInput(closeOxfordVoteSchema, request.data);

  const house = await getHouse(houseId);
  if (!house) throw new HttpsError('not-found', 'House not found');
  if (house.houseType !== 'oxford') {
    throw new HttpsError('failed-precondition', 'Oxford voting is not active for this house');
  }
  await enforceHouseEntitlement(house, houseId);

  // Live claims, not the ID token: a just-revoked admin can't close a vote.
  const claims = await liveClaims(uid);
  if (!holds(claims, 'admin', houseId) && !holds(claims, 'superAdmin', houseId)) {
    throw new HttpsError('permission-denied', 'Only a house admin can close a vote');
  }

  const voteRef = houseCollection.doc(houseId).collection('votes').doc(voteId);
  const outcome = await ratsFirestore.runTransaction(async (tx) => {
    const snap = await tx.get(voteRef);
    if (!snap.exists) throw new HttpsError('not-found', 'Vote not found');
    const vote = snap.data() ?? {};
    if (vote.closedAt) throw new HttpsError('failed-precondition', 'This vote is already closed');
    const passed = votePassed(vote.results, vote.threshold);
    // ISO, as the Vote model and the charter check (new Date(closedAt)) read it.
    const closedAt = new Date().toISOString();
    tx.update(voteRef, { closedAt, passed, closedBy: uid });
    return { passed, closedAt };
  });

  logger.info('closeOxfordVote: vote closed', { houseId, voteId, passed: outcome.passed });
  return outcome;
});
