import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
} from "@react-native-firebase/firestore";
import { httpsCallable } from "@react-native-firebase/functions";
import { firestore, functions } from "../../../firebase-setup";
import { Vote } from "../../entities/oxford/Vote";
import { logException } from "../../util/logging";

const votesOf = (houseId: string) =>
  collection(doc(collection(firestore, "houses"), houseId), "votes");

export async function createVote(
  houseId: string,
  vote: Omit<Vote, "id">
): Promise<Vote> {
  try {
    const ref = doc(votesOf(houseId));

    const newVote: Vote = {
      ...vote,
      id: ref.id,
      houseId,
      results: {},
      individualVotes: {},
      voterIds: [],
      passed: false,
      createdAt: new Date().toISOString(),
    };

    await setDoc(ref, newVote);
    return newVote;
  } catch (error) {
    logException(error);
    throw new Error("Failed to create vote");
  }
}

export async function getVotes(houseId: string): Promise<Vote[]> {
  try {
    const snapshot = await getDocs(query(votesOf(houseId), orderBy("createdAt", "desc")));

    return snapshot.docs.map((vote) => ({ ...vote.data(), id: vote.id } as Vote));
  } catch (error) {
    logException(error);
    throw new Error("Failed to load votes");
  }
}

// Hardened 2026-07-07: castVote used to run a client-side Firestore
// transaction that wrote results/individualVotes/voterIds directly, with only
// "isGuestOrAdmin && houseOxfordActive" enforced by firestore.rules — no
// field-level scoping. Anonymous ballots carry no signed identity in the vote
// document itself, so a modified client (or a raw Firestore write) could set
// those fields to anything: inflate a tally, clear its own guestId out of
// voterIds to re-vote, or edit another guest's individualVotes entry. The
// "already voted" check below was real code, but it was never a security
// boundary. Vote casting now goes through the castOxfordVote Cloud Function
// (Admin SDK), which resolves the caller's guestId from their own auth uid
// rather than trusting a client-supplied guestId, and firestore.rules denies
// direct client writes to votes/{voteId} entirely.
export async function castVote(
  houseId: string,
  voteId: string,
  // Accepted for call-site compatibility (callers already have their own
  // guestId for local UI state), but intentionally NOT sent to the server —
  // the callable resolves the true guestId from the caller's own auth uid.
  _callerBelievedGuestId: string,
  choice: "yes" | "no" | "abstain"
): Promise<void> {
  try {
    await httpsCallable(functions, "castOxfordVote")({
      houseId,
      voteId,
      choice,
    });
  } catch (error: any) {
    logException(error);
    if (error?.message === "You have already voted on this poll.") {
      throw new Error("You have already voted on this poll.");
    }
    throw new Error("Failed to cast vote");
  }
}

/**
 * Closes an open vote (XL-32): the closeOxfordVote callable, house admins only
 * by their live claim, sets closedAt and passed; castOxfordVote then refuses
 * further ballots. Nothing else closes a vote: the rules deny client updates.
 */
export async function closeVote(
  houseId: string,
  voteId: string
): Promise<{ passed: boolean; closedAt: string }> {
  try {
    const response = await httpsCallable(functions, "closeOxfordVote")({
      houseId,
      voteId,
    });
    return response.data as { passed: boolean; closedAt: string };
  } catch (error) {
    logException(error, "closeVote failed");
    throw new Error("Failed to close vote");
  }
}

export type VoteResult = "passed" | "failed" | "pending";

/**
 * The pass threshold closeOxfordVote applies: the vote's own threshold, never
 * below a simple majority (a minority never passes a vote).
 */
export const MIN_PASS_THRESHOLD = 0.5;

export function effectiveThreshold(threshold?: number): number {
  const t = typeof threshold === "number" && threshold > 0 ? threshold : 0.8;
  return Math.max(t, MIN_PASS_THRESHOLD);
}

/**
 * A closed vote shows the result the server stored when closing it
 * (closeOxfordVote writes `passed`), so the app never disagrees with it: no
 * ballots is "did not pass". An open vote is pending.
 */
export function calculateResult(
  vote: Vote,
  _threshold: number = 0.8
): VoteResult {
  if (!vote.closedAt) {
    return "pending";
  }
  return vote.passed === true ? "passed" : "failed";
}

/**
 * What closing an open vote now would produce, by the server's rule: yes over
 * all ballots (abstain included) against the effective threshold; no ballots
 * does not pass.
 */
export function projectedResult(vote: Vote): "passed" | "failed" {
  const totalVotes = Object.values(vote.results ?? {}).reduce(
    (sum, count) => sum + count,
    0
  );
  if (totalVotes === 0) {
    return "failed";
  }
  const yesVotes = vote.results?.["yes"] || 0;
  return yesVotes / totalVotes >= effectiveThreshold(vote.threshold)
    ? "passed"
    : "failed";
}
