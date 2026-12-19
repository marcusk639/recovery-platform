/**
 * Tests for the getMessagingProfiles callable.
 *
 * Direct messages need three things about another member: their name, their
 * photo and whether they accept DMs. users/{uid} is readable only by its owner,
 * and opening it would expose fields people hide (phone, email, sobriety date,
 * other groups), so this callable returns just those three, and only for people
 * who share a group with the caller according to the members docs.
 */

type Doc = Record<string, unknown>;

let mockMembers: { groupId: string; userId: string }[] = [];
let mockUsers: Record<string, Doc> = {};
const mockReads = jest.fn();

jest.mock("../utils/firebase", () => ({
  db: {
    collection: (name: string) => ({
      where: (field: string, op: string, value: unknown) => ({
        get: async () => {
          mockReads(name, field, value);
          if (name !== "members" || field !== "userId" || op !== "==") {
            throw new Error(`unexpected query ${name}.${field} ${op}`);
          }
          return {
            docs: mockMembers
              .filter((m) => m.userId === value)
              .map((m) => ({ data: () => m })),
          };
        },
      }),
      doc: (id: string) => ({
        get: async () => {
          mockReads(name, id);
          const data = name === "users" ? mockUsers[id] : undefined;
          return { exists: data !== undefined, data: () => data };
        },
      }),
    }),
  },
}));

import { getMessagingProfiles } from "../callable/getMessagingProfiles";

const CALLER = "caller";

function call(data: unknown, uid: string | null = CALLER) {
  const handler = getMessagingProfiles as unknown as (
    r: unknown,
  ) => Promise<any>;
  return handler({ auth: uid ? { uid } : undefined, data });
}

const member = (userId: string, ...groupIds: string[]) =>
  groupIds.forEach((groupId) => mockMembers.push({ groupId, userId }));

beforeEach(() => {
  jest.clearAllMocks();
  mockMembers = [];
  mockUsers = {
    peer: {
      displayName: "Peer",
      photoUrl: "https://example.com/p.jpg",
      email: "peer@example.com",
      phoneNumber: "555-0100",
      showPhoneNumber: false,
      sobrietyStartDate: "2020-01-15",
      homeGroups: ["g1", "g9"],
      fcmTokens: ["token"],
      stripeCustomerId: "cus_x",
      privacySettings: { allowDirectMessages: true, showPhoneNumber: false },
    },
    stranger: { displayName: "Stranger", homeGroups: ["g1"] },
    quiet: {
      displayName: "Quiet",
      privacySettings: { allowDirectMessages: false },
    },
    plain: { displayName: "Plain" },
  };
  member(CALLER, "g1");
  member("peer", "g1", "g9");
  member("quiet", "g1");
  member("plain", "g1");
  member("stranger", "g2");
});

describe("getMessagingProfiles", () => {
  it("rejects a signed-out caller before any read", async () => {
    await expect(call({ userIds: ["peer"] }, null)).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(mockReads).not.toHaveBeenCalled();
  });

  it("rejects invalid input before any read", async () => {
    for (const data of [
      undefined,
      {},
      { userIds: [] },
      { userIds: [""] },
      { userIds: [42] },
      { userIds: "peer" },
      { userIds: Array.from({ length: 51 }, (_, i) => `u${i}`) },
    ]) {
      await expect(call(data)).rejects.toMatchObject({
        code: "invalid-argument",
      });
    }
    expect(mockReads).not.toHaveBeenCalled();
  });

  it("returns only name, photo and DM consent for someone in a shared group", async () => {
    const result = await call({ userIds: ["peer"] });

    expect(result).toEqual({
      profiles: [
        {
          userId: "peer",
          displayName: "Peer",
          photoUrl: "https://example.com/p.jpg",
          acceptsDirectMessages: true,
        },
      ],
    });
  });

  it("leaves out someone who shares no group, even if their users doc lists one", async () => {
    // stranger's users doc says g1, but the members docs say g2 only.
    const result = await call({ userIds: ["stranger"] });

    expect(result).toEqual({ profiles: [] });
    expect(mockReads).not.toHaveBeenCalledWith("users", "stranger");
  });

  it("reports DM consent: off only when the person turned it off", async () => {
    const result = await call({ userIds: ["quiet", "plain"] });

    expect(
      result.profiles.map((p: Doc) => [p.userId, p.acceptsDirectMessages]),
    ).toEqual([
      ["quiet", false],
      ["plain", true],
    ]);
  });

  it("leaves out the caller, missing users and duplicates", async () => {
    member("ghost", "g1");

    const result = await call({ userIds: ["peer", CALLER, "ghost", "peer"] });

    expect(result.profiles.map((p: Doc) => p.userId)).toEqual(["peer"]);
  });

  it("reads no one else when the caller is in no group", async () => {
    mockMembers = mockMembers.filter((m) => m.userId !== CALLER);

    expect(await call({ userIds: ["peer"] })).toEqual({ profiles: [] });
    expect(mockReads).toHaveBeenCalledTimes(1);
  });
});
