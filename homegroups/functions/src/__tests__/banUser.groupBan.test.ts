/**
 * A group ban removes the user's membership. The group's memberCount is left
 * to onMemberWrite, which recounts the members docs on every join and leave:
 * a separate decrement could land after that recount and leave the count one
 * low, and it also ran when the user wasn't a member.
 */
export {};

const mockWrites: { op: string; path: string; data?: unknown }[] = [];
let mockDocs: Record<string, Record<string, unknown>> = {};

jest.mock("firebase-admin", () => ({
  firestore: {
    FieldValue: {
      serverTimestamp: () => "SERVER_TIMESTAMP",
      increment: (n: number) => ({ increment: n }),
      arrayRemove: (v: unknown) => ({ arrayRemove: v }),
    },
    Timestamp: { fromDate: (d: Date) => d },
  },
}));

jest.mock("../utils/subscriptionGuard", () => ({
  assertGroupActive: () => undefined,
}));

jest.mock("../utils/firebase", () => ({
  db: {
    collection: (name: string) => ({
      doc: (id = "ban-1") => {
        const path = `${name}/${id}`;
        return {
          id,
          get: async () => ({
            exists: mockDocs[path] !== undefined,
            data: () => mockDocs[path],
          }),
          set: async (data: unknown) =>
            mockWrites.push({ op: "set", path, data }),
          update: async (data: unknown) =>
            mockWrites.push({ op: "update", path, data }),
          delete: async () => mockWrites.push({ op: "delete", path }),
        };
      },
    }),
  },
}));

import { banUser } from "../callable/banUser";

const call = (data: unknown) =>
  (banUser as unknown as (r: unknown) => Promise<unknown>)({
    auth: { uid: "admin", token: {} },
    data,
  });

const ban = {
  userId: "u1",
  userName: "User",
  reason: "Repeated harassment",
  groupId: "g1",
};

beforeEach(() => {
  mockWrites.length = 0;
  mockDocs = {
    "groups/g1": { admins: ["admin"], memberCount: 5 },
    "users/admin": { displayName: "Admin" },
    "users/u1": { displayName: "User" },
  };
});

describe("banUser (group ban)", () => {
  it("removes the membership and leaves memberCount to onMemberWrite", async () => {
    mockDocs["members/g1_u1"] = { groupId: "g1", userId: "u1" };

    await call(ban);

    expect(mockWrites).toContainEqual({ op: "delete", path: "members/g1_u1" });
    expect(mockWrites.filter((w) => w.path === "groups/g1")).toEqual([]);
    expect(mockWrites).toContainEqual({
      op: "update",
      path: "users/u1",
      data: { homeGroups: { arrayRemove: "g1" } },
    });
  });

  it("doesn't touch the group when the user wasn't a member", async () => {
    await call(ban);

    expect(mockWrites.filter((w) => w.path === "groups/g1")).toEqual([]);
    expect(mockWrites.some((w) => w.op === "delete")).toBe(false);
  });
});
