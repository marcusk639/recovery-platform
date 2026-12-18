import {
  onCall,
  CallableRequest,
  HttpsError,
} from "firebase-functions/v2/https";
import { z } from "zod";
import { db } from "../utils/firebase";
import { requireAuth, validateData } from "../utils/callableWrapper";

interface GetGroupSponsorshipAnalyticsInput {
  groupId: string;
}

/**
 * Same shape as the mobile SponsorshipAnalytics type
 * (homegroups/mobile/src/types/sponsorship.ts). Aggregates only.
 */
export interface GroupSponsorshipAnalytics {
  /** Percent (0-100) of the group's sponsorships with status "completed". */
  successRate: number;
  /** Mean length in days of completed sponsorships that have an endDate. */
  averageDuration: number;
  /** Up to five most frequent groups/{groupId}/challenges types, by count. */
  commonChallenges: { challenge: string; count: number }[];
  /** groups/{groupId}/solutions descriptions with their success rates. */
  solutions: { solution: string; successRate: number }[];
}

const schema = z.object({
  groupId: z.string().trim().min(1),
});

const DAY_MS = 1000 * 60 * 60 * 24;

/** Firestore Timestamp, Date, ISO string or epoch millis to epoch millis. */
function toMillis(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "object" && typeof (value as any).toDate === "function") {
    return (value as { toDate: () => Date }).toDate().getTime();
  }
  if (value instanceof Date || typeof value === "string" || typeof value === "number") {
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

/**
 * Group admin, mirroring firestore.rules isGroupAdmin: superAdmin or
 * adminGroups claims first, then the members/{groupId}_{uid} document
 * (isAdmin, or the "admin" role as openElection accepts) for stale claims.
 */
async function assertGroupAdmin(
  request: CallableRequest<unknown>,
  uid: string,
  groupId: string,
): Promise<void> {
  const token = (request.auth?.token ?? {}) as Record<string, unknown>;
  if (token.superAdmin === true) return;
  const adminGroups = token.adminGroups;
  if (Array.isArray(adminGroups) && adminGroups.includes(groupId)) return;

  const member = await db.collection("members").doc(`${groupId}_${uid}`).get();
  const data = member.exists ? member.data() ?? {} : {};
  const roles = Array.isArray(data.roles) ? data.roles : [];
  if (data.isAdmin === true || roles.includes("admin")) return;

  throw new HttpsError(
    "permission-denied",
    "Only group admins can view sponsorship analytics.",
  );
}

async function sponsorshipStats(groupId: string) {
  const snapshot = await db
    .collection("sponsorships")
    .where("groupId", "==", groupId)
    .get();
  const sponsorships = snapshot.docs.map((doc) => doc.data());

  const completed = sponsorships.filter((s) => s.status === "completed");
  const successRate =
    sponsorships.length > 0 ? (completed.length / sponsorships.length) * 100 : 0;

  const durations: number[] = [];
  for (const s of completed) {
    const start = toMillis(s.startDate);
    const end = toMillis(s.endDate);
    if (start === null || end === null) continue;
    durations.push((end - start) / DAY_MS);
  }
  const averageDuration =
    durations.length > 0
      ? durations.reduce((a, b) => a + b, 0) / durations.length
      : 0;

  return { successRate, averageDuration };
}

async function challengesAndSolutions(groupId: string) {
  const groupRef = db.collection("groups").doc(groupId);
  const [challengesSnap, solutionsSnap] = await Promise.all([
    groupRef.collection("challenges").get(),
    groupRef.collection("solutions").get(),
  ]);

  const counts = new Map<string, number>();
  for (const doc of challengesSnap.docs) {
    const type = doc.data().type;
    if (typeof type !== "string" || type === "") continue;
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  const commonChallenges = [...counts.entries()]
    .map(([challenge, count]) => ({ challenge, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const solutions = solutionsSnap.docs
    .map((doc) => doc.data())
    .filter(
      (s) => typeof s.description === "string" && typeof s.successRate === "number",
    )
    .map((s) => ({ solution: s.description as string, successRate: s.successRate as number }));

  return { commonChallenges, solutions };
}

/**
 * getGroupSponsorshipAnalytics — the SponsorshipAnalyticsScreen numbers for
 * one group, computed with the Admin SDK so the client no longer reads every
 * sponsorship in the group (which the sponsorships rules deny, since pairings
 * are private to the pair). Group admins only. Returns aggregates only: no
 * sponsor or sponsee ids, names or per-pairing data.
 */
export const getGroupSponsorshipAnalytics = onCall(
  async (
    request: CallableRequest<GetGroupSponsorshipAnalyticsInput>,
  ): Promise<GroupSponsorshipAnalytics> => {
    const uid = requireAuth(request);
    const { groupId } = validateData(schema, request.data);
    await assertGroupAdmin(request, uid, groupId);

    const [stats, extras] = await Promise.all([
      sponsorshipStats(groupId),
      challengesAndSolutions(groupId),
    ]);

    return {
      successRate: stats.successRate,
      averageDuration: stats.averageDuration,
      commonChallenges: extras.commonChallenges,
      solutions: extras.solutions,
    };
  },
);
