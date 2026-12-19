/**
 * Tests for the searchGroupsByName callable.
 *
 * Onboarding searches for a group before sign-in, when the groups read rule
 * denies a client query. This callable runs the app's name search with the
 * Admin SDK and returns only public fields, so a signed-out caller never sees
 * admins, Stripe ids, treasury data or pending admin requests.
 */

type Group = { id: string } & Record<string, unknown>;

let mockGroups: Group[] = [];
const mockCollection = jest.fn();

// An in-memory `groups` collection that answers the two query shapes the
// callable uses: a name-prefix range and an exact-city match.
function mockQuery(filters: ((g: Group) => boolean)[], max?: number): any {
  const add = (filter: (g: Group) => boolean) =>
    mockQuery([...filters, filter], max);
  return {
    orderBy: () => mockQuery(filters, max),
    startAt: (v: string) => add((g) => String(g.name ?? "") >= v),
    endAt: (v: string) => add((g) => String(g.name ?? "") <= v),
    where: (field: string, op: string, v: unknown) => {
      if (op !== "==") throw new Error(`unexpected op ${op}`);
      return add((g) => g[field] === v);
    },
    limit: (n: number) => mockQuery(filters, n),
    get: async () => {
      const hits = mockGroups
        .filter((g) => filters.every((f) => f(g)))
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));
      return {
        docs: hits.slice(0, max ?? hits.length).map(({ id, ...data }) => ({
          id,
          data: () => data,
        })),
      };
    },
  };
}

jest.mock("../utils/firebase", () => ({
  db: {
    collection: (name: string) => {
      mockCollection(name);
      return mockQuery([]);
    },
  },
}));

const mockEnforceRateLimit = jest.fn();
jest.mock("../utils/rateLimit", () => ({
  enforceRateLimit: (key: string) => mockEnforceRateLimit(key),
  callerKey: () => "203.0.113.9",
}));

import { searchGroupsByName } from "../callable/searchGroupsByName";

function call(data: unknown, auth: unknown = undefined) {
  const handler = searchGroupsByName as unknown as (r: unknown) => Promise<any>;
  return handler({ auth, data });
}

const group = (id: string, fields: Record<string, unknown>): Group => ({
  id,
  type: "AA",
  isClaimed: false,
  ...fields,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockGroups = [];
});

describe("searchGroupsByName", () => {
  it("rejects input without a usable name or location, before any read", async () => {
    for (const data of [
      undefined,
      {},
      { name: "a" },
      { name: "  " },
      { name: 42 },
      { location: "x" },
      { name: "Hope", limit: 0 },
      { name: "Hope", limit: 51 },
      { name: "x".repeat(101) },
    ]) {
      await expect(call(data)).rejects.toMatchObject({
        code: "invalid-argument",
      });
    }
    expect(mockCollection).not.toHaveBeenCalled();
  });

  it("answers a signed-out caller with only public fields", async () => {
    mockGroups = [
      group("g1", {
        name: "Hope Group",
        placeName: "Church Hall",
        city: "Austin",
        state: "TX",
        isClaimed: true,
        admins: ["admin-uid"],
        adminUids: ["admin-uid"],
        pendingAdminRequests: [{ uid: "x", email: "x@example.com" }],
        stripeCustomerId: "cus_secret",
        stripeConnectAccountId: "acct_secret",
        treasury: { balance: 900 },
        paymentLinks: { venmo: "@hope" },
        memberCount: 12,
        address: "1 Main St",
      }),
    ];

    const result = await call({ name: "Hope" });

    expect(result).toEqual([
      {
        id: "g1",
        name: "Hope Group",
        type: "AA",
        placeName: "Church Hall",
        city: "Austin",
        state: "TX",
        isClaimed: true,
      },
    ]);
  });

  it("finds a group typed in lowercase or Title case, once", async () => {
    mockGroups = [group("g1", { name: "Hope Group" })];

    const lower = await call({ name: "hope" });
    const title = await call({ name: "HOPE" });

    expect(lower.map((g: Group) => g.id)).toEqual(["g1"]);
    expect(title.map((g: Group) => g.id)).toEqual(["g1"]);
  });

  it("leaves out groups that turned their public profile off", async () => {
    mockGroups = [
      group("g1", { name: "Hope Group", publicProfileEnabled: false }),
      group("g2", { name: "Hope Again", publicProfileEnabled: true }),
      group("g3", { name: "Hope Third" }),
    ];

    const result = await call({ name: "Hope" });

    expect(result.map((g: Group) => g.id).sort()).toEqual(["g2", "g3"]);
  });

  it("narrows a name search by location text in city, state, zip or location", async () => {
    mockGroups = [
      group("g1", { name: "Hope Austin", city: "Austin" }),
      group("g2", { name: "Hope Dallas", city: "Dallas", state: "TX" }),
      group("g3", { name: "Hope Zip", zip: "78701" }),
      group("g4", { name: "Hope Loc", location: "North Austin library" }),
    ];

    const result = await call({ name: "Hope", location: "austin" });

    expect(result.map((g: Group) => g.id).sort()).toEqual(["g1", "g4"]);
  });

  it("a location-only search merges name matches and exact-city matches", async () => {
    mockGroups = [
      group("g1", { name: "Austin Serenity" }),
      group("g2", { name: "Downtown", city: "Austin" }),
      group("g3", { name: "Austin Downtown", city: "Austin" }),
      group("g4", { name: "Elsewhere", city: "Dallas" }),
    ];

    const result = await call({ location: "Austin" });

    expect(result.map((g: Group) => g.id).sort()).toEqual(["g1", "g2", "g3"]);
  });

  it("rate-limits a signed-out caller by address before any read", async () => {
    mockEnforceRateLimit.mockRejectedValueOnce(
      Object.assign(new Error("Too many requests."), {
        code: "resource-exhausted",
      }),
    );

    await expect(call({ name: "Hope" })).rejects.toMatchObject({
      code: "resource-exhausted",
    });
    expect(mockEnforceRateLimit).toHaveBeenCalledWith(
      "searchGroupsByName:203.0.113.9",
    );
    expect(mockCollection).not.toHaveBeenCalled();
  });

  it("does not rate-limit a signed-in caller", async () => {
    await call({ name: "Hope" }, { uid: "u1" });

    expect(mockEnforceRateLimit).not.toHaveBeenCalled();
  });

  it("returns at most the requested number of groups", async () => {
    mockGroups = Array.from({ length: 30 }, (_, i) =>
      group(`g${i}`, { name: `Hope ${String(i).padStart(2, "0")}` }),
    );

    expect(await call({ name: "Hope", limit: 5 })).toHaveLength(5);
    expect(await call({ name: "Hope" })).toHaveLength(20);
  });

  // Onboarding's useGroupSearch asks for 50 results (GroupSearchOnboarding).
  it("accepts the 50 results onboarding asks for", async () => {
    mockGroups = Array.from({ length: 60 }, (_, i) =>
      group(`g${i}`, { name: `Hope ${String(i).padStart(2, "0")}` }),
    );

    expect(await call({ name: "Hope", limit: 50 })).toHaveLength(50);
  });
});
