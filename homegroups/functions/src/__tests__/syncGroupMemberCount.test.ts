/**
 * syncGroupMemberCount keeps groups/{id}.memberCount equal to the number of
 * members docs for the group. Joining and leaving write only the members doc
 * (clients can't update a group they don't administer), so the server owns
 * the count. The count and the write share one transaction so two joins at
 * once can't leave a stale value.
 */
export {};

let mockMemberCount = 0;
let mockGroup: Record<string, unknown> | undefined;
const mockUpdate = jest.fn();
const mockTransactions = jest.fn();
const mockCountQueries = jest.fn();

jest.mock("../utils/firebase", () => ({
  db: {
    collection: (name: string) => ({
      where: (field: string, op: string, value: unknown) => ({
        count: () => {
          mockCountQueries(name, field, op, value);
          return { kind: "count" };
        },
      }),
      doc: (id: string) => ({ kind: "doc", path: `${name}/${id}` }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      mockTransactions();
      return fn({
        get: async (target: { kind: string }) =>
          target.kind === "count"
            ? { data: () => ({ count: mockMemberCount }) }
            : { exists: mockGroup !== undefined, data: () => mockGroup },
        update: (ref: { path: string }, data: unknown) =>
          mockUpdate(ref.path, data),
      });
    },
  },
}));

import { syncGroupMemberCount } from "../triggers/firestore/syncGroupMemberCount";

beforeEach(() => {
  jest.clearAllMocks();
  mockMemberCount = 0;
  mockGroup = undefined;
});

describe("syncGroupMemberCount", () => {
  it("writes the number of the group's members docs to memberCount, in a transaction", async () => {
    mockMemberCount = 7;
    mockGroup = { name: "Hope", memberCount: 6 };

    await syncGroupMemberCount("g1");

    expect(mockCountQueries).toHaveBeenCalledWith(
      "members",
      "groupId",
      "==",
      "g1",
    );
    expect(mockTransactions).toHaveBeenCalledTimes(1);
    expect(mockUpdate).toHaveBeenCalledWith("groups/g1", { memberCount: 7 });
  });

  it("corrects a count that drifted upward", async () => {
    mockMemberCount = 2;
    mockGroup = { memberCount: 9 };

    await syncGroupMemberCount("g1");

    expect(mockUpdate).toHaveBeenCalledWith("groups/g1", { memberCount: 2 });
  });

  it("sets the count on a group that has none yet", async () => {
    mockMemberCount = 1;
    mockGroup = { name: "New" };

    await syncGroupMemberCount("g1");

    expect(mockUpdate).toHaveBeenCalledWith("groups/g1", { memberCount: 1 });
  });

  it("writes nothing when the count is already right", async () => {
    mockMemberCount = 4;
    mockGroup = { memberCount: 4 };

    await syncGroupMemberCount("g1");

    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it("writes nothing for a group that no longer exists", async () => {
    mockGroup = undefined;

    await syncGroupMemberCount("g1");

    expect(mockUpdate).not.toHaveBeenCalled();
  });
});
