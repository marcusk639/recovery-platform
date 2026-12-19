/**
 * Tests for the getGroupSponsorshipAnalytics callable.
 *
 * It computes the SponsorshipAnalytics shape the mobile screen renders
 * (successRate, averageDuration, commonChallenges, solutions) with the Admin
 * SDK, for group admins only, and returns aggregates only.
 */

type Doc = Record<string, unknown>;

const store: {
  member: Doc | null;
  sponsorships: Doc[];
  challenges: Doc[];
  solutions: Doc[];
} = { member: null, sponsorships: [], challenges: [], solutions: [] };
const mockSponsorshipWhere = jest.fn();

function snap(docs: Doc[]) {
  return {
    docs: docs.map((d, i) => ({ id: `doc${i}`, data: () => d })),
    size: docs.length,
  };
}

jest.mock("../utils/firebase", () => {
  const collection = (name: string): any => {
    if (name === "members") {
      return {
        doc: (id: string) => ({
          get: async () => ({
            id,
            exists: store.member !== null,
            data: () => store.member ?? undefined,
          }),
        }),
      };
    }
    if (name === "sponsorships") {
      const query: any = {
        where: (...args: unknown[]) => {
          mockSponsorshipWhere(...args);
          return query;
        },
        get: async () => snap(store.sponsorships),
      };
      return query;
    }
    if (name === "groups") {
      return {
        doc: () => ({
          collection: (sub: string) => ({
            get: async () =>
              snap(sub === "challenges" ? store.challenges : store.solutions),
          }),
        }),
      };
    }
    throw new Error(`unexpected collection ${name}`);
  };
  return { db: { collection } };
});

import { getGroupSponsorshipAnalytics } from "../callable/getGroupSponsorshipAnalytics";

const ADMIN = "admin-uid";
const GROUP = "group-1";
const DAY = 24 * 60 * 60 * 1000;

// A Firestore Timestamp as the Admin SDK returns it: toDate(), no getTime().
function ts(date: Date) {
  return { toDate: () => date, seconds: Math.floor(date.getTime() / 1000) };
}

function call(
  data: unknown,
  opts: { uid?: string | null; token?: Record<string, unknown> } = {},
) {
  const uid = opts.uid === undefined ? ADMIN : opts.uid;
  const handler = getGroupSponsorshipAnalytics as unknown as (
    req: unknown,
  ) => Promise<any>;
  return handler({
    auth: uid ? { uid, token: opts.token ?? {} } : undefined,
    data,
  });
}

const ZEROED = {
  successRate: 0,
  averageDuration: 0,
  commonChallenges: [],
  solutions: [],
};

describe("getGroupSponsorshipAnalytics", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    store.member = { groupId: GROUP, userId: ADMIN, isAdmin: true };
    store.sponsorships = [];
    store.challenges = [];
    store.solutions = [];
  });

  describe("authorization and input", () => {
    it("rejects an unauthenticated caller", async () => {
      await expect(call({ groupId: GROUP }, { uid: null })).rejects.toMatchObject(
        { code: "unauthenticated" },
      );
    });

    it("rejects invalid input", async () => {
      await expect(call({})).rejects.toMatchObject({ code: "invalid-argument" });
      await expect(call({ groupId: "  " })).rejects.toMatchObject({
        code: "invalid-argument",
      });
    });

    it("rejects a group member who is not an admin", async () => {
      store.member = { groupId: GROUP, userId: ADMIN, isAdmin: false, roles: ["member"] };
      await expect(call({ groupId: GROUP })).rejects.toMatchObject({
        code: "permission-denied",
      });
      expect(mockSponsorshipWhere).not.toHaveBeenCalled();
    });

    it("rejects a caller with no membership in the group", async () => {
      store.member = null;
      await expect(call({ groupId: GROUP })).rejects.toMatchObject({
        code: "permission-denied",
      });
    });

    it("rejects an admin claim for a different group", async () => {
      store.member = null;
      await expect(
        call({ groupId: GROUP }, { token: { adminGroups: ["other-group"] } }),
      ).rejects.toMatchObject({ code: "permission-denied" });
    });

    it("allows an admin by members doc (isAdmin or the admin role)", async () => {
      await expect(call({ groupId: GROUP })).resolves.toEqual(ZEROED);
      store.member = { groupId: GROUP, userId: ADMIN, roles: ["admin", "member"] };
      await expect(call({ groupId: GROUP })).resolves.toEqual(ZEROED);
    });

    it("allows an admin by adminGroups claim without a members doc", async () => {
      store.member = null;
      await expect(
        call({ groupId: GROUP }, { token: { adminGroups: [GROUP] } }),
      ).resolves.toEqual(ZEROED);
    });

    it("allows a super admin", async () => {
      store.member = null;
      await expect(
        call({ groupId: GROUP }, { token: { superAdmin: true } }),
      ).resolves.toEqual(ZEROED);
    });
  });

  describe("analytics", () => {
    it("returns zeroed analytics for a group with no sponsorships", async () => {
      await expect(call({ groupId: GROUP })).resolves.toEqual(ZEROED);
      expect(mockSponsorshipWhere).toHaveBeenCalledWith("groupId", "==", GROUP);
    });

    it("computes exact rates and durations over mixed statuses, from Timestamps", async () => {
      const start = new Date("2026-01-01T00:00:00Z");
      store.sponsorships = [
        // completed after 10 days
        {
          sponsorId: "s1",
          sponseeId: "e1",
          status: "completed",
          startDate: ts(start),
          endDate: ts(new Date(start.getTime() + 10 * DAY)),
        },
        // completed after 30 days
        {
          sponsorId: "s2",
          sponseeId: "e2",
          status: "completed",
          startDate: ts(start),
          endDate: ts(new Date(start.getTime() + 30 * DAY)),
        },
        // completed but no endDate: counts as a success, not in the average
        { sponsorId: "s3", sponseeId: "e3", status: "completed", startDate: ts(start) },
        // active and terminated with an endDate: neither counts
        { sponsorId: "s4", sponseeId: "e4", status: "active", startDate: ts(start) },
        {
          sponsorId: "s5",
          sponseeId: "e5",
          status: "terminated",
          startDate: ts(start),
          endDate: ts(new Date(start.getTime() + 99 * DAY)),
        },
      ];
      const result = await call({ groupId: GROUP });
      expect(result.successRate).toBe(60); // 3 of 5 completed
      expect(result.averageDuration).toBe(20); // (10 + 30) / 2
    });

    it("also accepts plain Date and ISO-string dates", async () => {
      store.sponsorships = [
        {
          status: "completed",
          startDate: new Date("2026-02-01T00:00:00Z"),
          endDate: "2026-02-05T00:00:00.000Z",
        },
      ];
      const result = await call({ groupId: GROUP });
      expect(result.successRate).toBe(100);
      expect(result.averageDuration).toBe(4);
    });

    it("skips completed sponsorships with an unreadable start date instead of failing", async () => {
      store.sponsorships = [
        { status: "completed", endDate: ts(new Date("2026-03-10T00:00:00Z")) },
        {
          status: "completed",
          startDate: ts(new Date("2026-03-01T00:00:00Z")),
          endDate: ts(new Date("2026-03-03T00:00:00Z")),
        },
      ];
      const result = await call({ groupId: GROUP });
      expect(result.successRate).toBe(100);
      expect(result.averageDuration).toBe(2);
    });

    it("counts the top five challenge types and lists solutions", async () => {
      store.challenges = [
        ...Array(3).fill({ type: "relapse" }),
        ...Array(2).fill({ type: "scheduling" }),
        { type: "a" },
        { type: "b" },
        { type: "c" },
        { type: "d" },
      ];
      store.solutions = [
        { description: "Daily check-in", successRate: 75, createdBy: "uid-x" },
        { description: "Weekly meeting", successRate: 50 },
      ];
      const result = await call({ groupId: GROUP });
      expect(result.commonChallenges).toEqual([
        { challenge: "relapse", count: 3 },
        { challenge: "scheduling", count: 2 },
        { challenge: "a", count: 1 },
        { challenge: "b", count: 1 },
        { challenge: "c", count: 1 },
      ]);
      expect(result.solutions).toEqual([
        { solution: "Daily check-in", successRate: 75 },
        { solution: "Weekly meeting", successRate: 50 },
      ]);
    });

    it("returns only aggregate fields, with no ids or names from the sponsorships", async () => {
      store.sponsorships = [
        {
          sponsorId: "sponsor-uid-123",
          sponsorName: "Sponsor Name",
          sponseeId: "sponsee-uid-456",
          sponseeName: "Sponsee Name",
          groupId: GROUP,
          status: "completed",
          startDate: ts(new Date("2026-01-01T00:00:00Z")),
          endDate: ts(new Date("2026-01-08T00:00:00Z")),
          notes: "private notes",
        },
      ];
      const result = await call({ groupId: GROUP });
      expect(Object.keys(result).sort()).toEqual([
        "averageDuration",
        "commonChallenges",
        "solutions",
        "successRate",
      ]);
      expect(JSON.stringify(result)).not.toMatch(
        /sponsor-uid-123|sponsee-uid-456|Sponsor Name|Sponsee Name|private notes|doc0/,
      );
      expect(typeof result.successRate).toBe("number");
      expect(typeof result.averageDuration).toBe("number");
    });
  });
});
