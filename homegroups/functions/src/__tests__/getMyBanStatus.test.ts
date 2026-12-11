/**
 * Tests for the getMyBanStatus callable.
 *
 * The callable reads user_bans with the Admin SDK so the collection stays
 * closed to clients, and returns only { isBanned, expiresAt } for the caller.
 */

const mockGet = jest.fn();
const mockWhere = jest.fn();

jest.mock("../utils/firebase", () => {
  const query: any = {
    where: (...args: unknown[]) => {
      mockWhere(...args);
      return query;
    },
    get: () => mockGet(),
  };
  return { db: { collection: jest.fn(() => query) } };
});

import { getMyBanStatus } from "../callable/getMyBanStatus";

const CALLER = "caller-uid";
const GROUP = "group-1";
const DAY = 24 * 60 * 60 * 1000;

// Mirrors a Firestore Timestamp closely enough for the callable.
function ts(date: Date) {
  return { toDate: () => date };
}

function bans(...docs: Record<string, unknown>[]) {
  mockGet.mockResolvedValue({ docs: docs.map((d) => ({ data: () => d })) });
}

function call(data: unknown, uid: string | null = CALLER) {
  const handler = getMyBanStatus as unknown as (req: unknown) => Promise<any>;
  return handler({ auth: uid ? { uid } : undefined, data });
}

describe("getMyBanStatus", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    bans();
  });

  it("rejects an unauthenticated caller", async () => {
    await expect(call({ groupId: GROUP }, null)).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("rejects invalid input", async () => {
    await expect(call({})).rejects.toMatchObject({ code: "invalid-argument" });
    await expect(call({ groupId: "" })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    await expect(call({ groupId: 42 })).rejects.toMatchObject({
      code: "invalid-argument",
    });
    expect(mockGet).not.toHaveBeenCalled();
  });

  it("queries only the caller's active bans, ignoring a userId in the payload", async () => {
    await call({ groupId: GROUP, userId: "someone-else" });
    expect(mockWhere).toHaveBeenCalledWith("userId", "==", CALLER);
    expect(mockWhere).toHaveBeenCalledWith("isActive", "==", true);
    expect(mockWhere).not.toHaveBeenCalledWith("userId", "==", "someone-else");
  });

  it("returns not banned when the caller has no bans", async () => {
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: false,
      expiresAt: null,
    });
  });

  it("returns banned for a permanent platform-wide ban", async () => {
    bans({ userId: CALLER, groupId: null, isActive: true, expiresAt: null });
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: true,
      expiresAt: null,
    });
  });

  it("returns banned for a permanent ban from this group", async () => {
    bans({ userId: CALLER, groupId: GROUP, isActive: true });
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: true,
      expiresAt: null,
    });
  });

  it("ignores a ban from another group", async () => {
    bans({ userId: CALLER, groupId: "other-group", isActive: true, expiresAt: null });
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: false,
      expiresAt: null,
    });
  });

  it("ignores an inactive ban", async () => {
    bans({ userId: CALLER, groupId: GROUP, isActive: false, expiresAt: null });
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: false,
      expiresAt: null,
    });
  });

  it("ignores an expired ban", async () => {
    bans({
      userId: CALLER,
      groupId: GROUP,
      isActive: true,
      expiresAt: ts(new Date(Date.now() - DAY)),
    });
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: false,
      expiresAt: null,
    });
  });

  it("returns the expiry of a ban that ends in the future", async () => {
    const until = new Date(Date.now() + 3 * DAY);
    bans({ userId: CALLER, groupId: null, isActive: true, expiresAt: ts(until) });
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: true,
      expiresAt: until.toISOString(),
    });
  });

  it("reports a permanent ban over a temporary one, and the latest expiry otherwise", async () => {
    const soon = new Date(Date.now() + DAY);
    const later = new Date(Date.now() + 5 * DAY);
    bans(
      { userId: CALLER, groupId: GROUP, isActive: true, expiresAt: ts(soon) },
      { userId: CALLER, groupId: null, isActive: true, expiresAt: ts(later) },
    );
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: true,
      expiresAt: later.toISOString(),
    });

    bans(
      { userId: CALLER, groupId: GROUP, isActive: true, expiresAt: ts(soon) },
      { userId: CALLER, groupId: null, isActive: true, expiresAt: null },
    );
    await expect(call({ groupId: GROUP })).resolves.toEqual({
      isBanned: true,
      expiresAt: null,
    });
  });

  it("returns exactly isBanned and expiresAt, never the ban's reason or author", async () => {
    bans({
      userId: CALLER,
      groupId: GROUP,
      isActive: true,
      expiresAt: null,
      reason: "private reason",
      bannedBy: "admin-uid",
      bannedByName: "Admin Name",
    });
    const result = await call({ groupId: GROUP });
    expect(Object.keys(result).sort()).toEqual(["expiresAt", "isBanned"]);
    expect(JSON.stringify(result)).not.toMatch(/private reason|admin-uid|Admin Name/);
  });
});
