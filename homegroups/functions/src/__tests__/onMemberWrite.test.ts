/**
 * onMemberWrite rebuilds the member's custom claims and, when a membership is
 * created or deleted, recounts the group's members (syncGroupMemberCount):
 * joining and leaving don't write memberCount themselves.
 */
export {};

jest.mock("firebase-functions", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock("firebase-functions/v1", () =>
  require("./fakes/v1Mock").withRunWith({
  firestore: {
    document: () => ({ onWrite: (handler: unknown) => handler }),
  },
}));

const mockSetClaims = jest.fn();
jest.mock("../utils/firebase", () => ({
  db: {
    collection: () => ({
      where: () => ({ get: async () => ({ docs: [] }) }),
    }),
  },
  auth: {
    getUser: async () => ({ customClaims: {} }),
    setCustomUserClaims: (...args: unknown[]) => mockSetClaims(...args),
  },
}));

const mockSync = jest.fn();
jest.mock("../triggers/firestore/syncGroupMemberCount", () => ({
  syncGroupMemberCount: (groupId: string) => mockSync(groupId),
}));

import { onMemberWrite } from "../triggers/firestore/onMemberWrite";

type Data = Record<string, unknown> | undefined;

const snap = (data: Data) => ({
  exists: data !== undefined,
  data: () => data,
});

const write = (before: Data, after: Data, memberId = "g1_u1") =>
  (onMemberWrite as unknown as (c: unknown, ctx: unknown) => Promise<unknown>)(
    { before: snap(before), after: snap(after) },
    { params: { memberId } },
  );

const member = (fields: Record<string, unknown> = {}) => ({
  userId: "u1",
  groupId: "g1",
  isAdmin: false,
  isTreasurer: false,
  roles: ["member"],
  ...fields,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("onMemberWrite", () => {
  it("recounts the group when someone joins", async () => {
    await write(undefined, member());

    expect(mockSync).toHaveBeenCalledWith("g1");
    expect(mockSetClaims).toHaveBeenCalled();
  });

  it("recounts the group when someone leaves", async () => {
    await write(member(), undefined);

    expect(mockSync).toHaveBeenCalledWith("g1");
  });

  it("takes the group from the doc id when the doc has none", async () => {
    await write(undefined, { userId: "u1" }, "g7_u1");

    expect(mockSync).toHaveBeenCalledWith("g7");
  });

  it("doesn't recount when a membership only changes roles", async () => {
    await write(member(), member({ isAdmin: true }));

    expect(mockSync).not.toHaveBeenCalled();
    expect(mockSetClaims).toHaveBeenCalled();
  });

  it("still rebuilds claims when the recount fails", async () => {
    mockSync.mockRejectedValueOnce(new Error("contention"));

    await write(undefined, member());

    expect(mockSetClaims).toHaveBeenCalled();
  });
});
