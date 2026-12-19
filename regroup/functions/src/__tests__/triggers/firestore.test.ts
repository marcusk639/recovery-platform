// src/__tests__/triggers/firestore.test.ts
//
// All firebase-admin and firebase-functions mocks must be declared before any
// imports that transitively pull in those modules.

// ─── firebase-admin ───────────────────────────────────────────────────────────
const mockSetCustomUserClaims = jest.fn().mockResolvedValue(undefined);
// Every uid resolves to an account holding a guest claim for house-1 unless a
// test overrides it. onGuestWrite only counts guest docs whose account holds a
// claim for the house (see util/guestMembership).
const mockGetUsers = jest.fn<Promise<any>, [{ uid: string }[]]>(async (ids) => ({
  users: ids.map((i) => ({
    uid: i.uid,
    customClaims: { guest: { "house-1": true } },
  })),
  notFound: [],
}));
const mockAuthInstance = {
  setCustomUserClaims: mockSetCustomUserClaims,
  getUsers: mockGetUsers,
};

// ─── Firestore query + batch mock ─────────────────────────────────────────────
const mockBatchUpdate = jest.fn();
const mockBatchCommit = jest.fn().mockResolvedValue(undefined);
const mockBatch = { update: mockBatchUpdate, commit: mockBatchCommit };

const mockGuestsGet = jest.fn();
const mockEesGet = jest.fn();
// onGuestWrite's delete cleanup looks up the account's other guest docs and
// admins docs (queries filtered on userId); those go to these mocks, and every
// other query to the collection's main mock.
const mockGuestsByUserGet = jest.fn().mockResolvedValue({ docs: [] });
const mockAdminsGet = jest.fn().mockResolvedValue({ docs: [] });
const mockHouseDocGet = jest.fn();
const mockQueryFilters: Array<Array<[string, string, unknown]>> = [];

function makeQueryChain(
  getFn: jest.Mock,
  byUserGetFn?: jest.Mock,
  filters: Array<[string, string, unknown]> = [],
): any {
  return {
    where: jest.fn((field: string, op: string, value: unknown) =>
      makeQueryChain(getFn, byUserGetFn, [...filters, [field, op, value]]),
    ),
    get: (...args: unknown[]) => {
      mockQueryFilters.push(filters);
      return byUserGetFn && filters.some(([f]) => f === "userId")
        ? byUserGetFn(...args)
        : getFn(...args);
    },
  };
}

jest.mock("firebase-admin", () => ({
  auth: jest.fn(() => mockAuthInstance),
  app: jest.fn(() => ({})),
  firestore: jest.fn(() => ({
    collection: jest.fn((name: string) => {
      if (name === "guests") return makeQueryChain(mockGuestsGet);
      if (name === "ees-records") return makeQueryChain(mockEesGet);
      return makeQueryChain(jest.fn().mockResolvedValue({ docs: [] }));
    }),
    batch: jest.fn(() => mockBatch),
  })),
  messaging: jest.fn(() => ({ sendEachForMulticast: jest.fn() })),
  initializeApp: jest.fn(),
}));

// ─── firebase-functions (logger used inside util modules) ─────────────────────
jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

// ─── v2 firestore trigger wrappers ───────────────────────────────────────────
jest.mock("firebase-functions/v2/firestore", () => ({
  onDocumentCreated: jest.fn((_pathOrOpts: any, handler?: any) =>
    typeof _pathOrOpts === "function" ? _pathOrOpts : (handler ?? _pathOrOpts),
  ),
  onDocumentUpdated: jest.fn((_pathOrOpts: any, handler?: any) =>
    typeof _pathOrOpts === "function" ? _pathOrOpts : (handler ?? _pathOrOpts),
  ),
  onDocumentDeleted: jest.fn((_pathOrOpts: any, handler?: any) =>
    typeof _pathOrOpts === "function" ? _pathOrOpts : (handler ?? _pathOrOpts),
  ),
  onDocumentWritten: jest.fn((_pathOrOpts: any, handler?: any) =>
    typeof _pathOrOpts === "function" ? _pathOrOpts : (handler ?? _pathOrOpts),
  ),
}));

// ─── rent/guestWriteRent ──────────────────────────────────────────────────────
// onGuestWrite's rent step has its own suites (rent/guestWriteRent.test.ts,
// triggers/guestWriteRentWiring.test.ts); this file's api/firestore mock has no
// rent collections.
jest.mock("../../rent/guestWriteRent", () => ({
  rentOnGuestWrite: jest.fn().mockResolvedValue("none"),
}));

// ─── util/notifications ───────────────────────────────────────────────────────
const mockSendNotification = jest.fn().mockResolvedValue(undefined);
jest.mock("../../util/notifications", () => ({
  sendNotification: (...args: any[]) => mockSendNotification(...args),
  createInviteNotification: jest.fn(),
}));

// ─── util/email ───────────────────────────────────────────────────────────────
const mockSendEmail = jest.fn().mockResolvedValue(undefined);
jest.mock("../../util/email", () => ({
  sendEmail: (...args: any[]) => mockSendEmail(...args),
  regroupEmail: "admin@regroup-app.com",
}));

// ─── api/firestore ────────────────────────────────────────────────────────────
// The contact doc sendContactEmail reads and marks (triggers/firestore/contactEmail.ts).
const mockUpdateContact = jest.fn().mockResolvedValue(undefined);
const mockContactGet = jest.fn();
const mockGetUser = jest.fn();
jest.mock("../../util/rateLimit", () => ({
  enforceAccountRateLimit: jest.fn().mockResolvedValue(undefined),
}));
// onGuestWrite also recounts a house's active residents (M7); that step has its
// own suites (houses/occupancy, triggers/guestWriteOccupancy) and is a no-op here.
jest.mock("../../houses/occupancy", () => ({
  ...jest.requireActual("../../houses/occupancy"),
  recountOccupancy: jest.fn(async () => ({ kind: "changed" })),
}));
jest.mock("../../api/firestore", () => ({
  contactCollection: {
    doc: jest.fn((id: string) => ({
      get: () => mockContactGet(id),
      update: (patch: unknown) => mockUpdateContact(id, patch),
    })),
  },
  createGuestId: jest.fn(() => "guest-id-mock"),
  createHouseId: jest.fn(() => "house-id-mock"),
  // Collections used transitively by util modules
  userCollection: { doc: jest.fn(() => ({ update: jest.fn() })) },
  app: {},
  addNotification: jest.fn(),
  getUser: (...args: any[]) => mockGetUser(...args),
  // onGuestWrite EES recalculation reads guestCollection + ratsFirestore directly.
  guestCollection: makeQueryChain(mockGuestsGet, mockGuestsByUserGet),
  adminCollection: makeQueryChain(mockAdminsGet),
  houseCollection: {
    ...makeQueryChain(jest.fn().mockResolvedValue({ docs: [], empty: true })),
    // The delete cleanup reads ownerId (the owner keeps the admin claim).
    doc: jest.fn(() => ({ get: (...a: unknown[]) => mockHouseDocGet(...a) })),
  },
  notificationCollection: {
    doc: jest.fn(() => ({ set: jest.fn(), update: jest.fn() })),
  },
  ratsFirestore: {
    collection: jest.fn((name: string) =>
      name === "ees-records"
        ? makeQueryChain(mockEesGet)
        : makeQueryChain(
            jest.fn().mockResolvedValue({ docs: [], empty: true }),
          ),
    ),
    batch: jest.fn(() => mockBatch),
  },
}));

// ─── util/admission ──────────────────────────────────────────────────────────
// Ticket settling and entitlement are covered with a real store in
// guestWrite.test.ts; here every active doc entitles.
const mockSettleTicket = jest.fn().mockResolvedValue([]);
jest.mock("../../util/admission", () => ({
  settleTicket: (...args: any[]) => mockSettleTicket(...args),
  entitlingDocs: async (_uid: string, _house: string, docs: unknown[]) => docs,
}));

// ─── util/houseRoles ─────────────────────────────────────────────────────────
// Role record of the account whose guest doc is deleted (null: none).
const mockReadRoleTier = jest.fn().mockResolvedValue(null);
const mockRecordRoleRevoke = jest.fn().mockResolvedValue(undefined);
// Live claims of the account (a superAdmin co-owner keeps the admin claim).
const mockLiveClaims = jest.fn().mockResolvedValue({});
jest.mock("../../util/houseRoles", () => ({
  ...jest.requireActual("../../util/houseRoles"),
  liveClaims: (...args: any[]) => mockLiveClaims(...args),
  readRoleTier: (...args: any[]) => mockReadRoleTier(...args),
  recordRoleRevoke: (...args: any[]) => mockRecordRoleRevoke(...args),
}));

// ─── util/claims ─────────────────────────────────────────────────────────────
const mockDeleteClaim = jest.fn();
const mockRevokeHouseRoles = jest.fn().mockResolvedValue(undefined);
jest.mock("../../util/claims", () => ({
  deleteClaim: (...args: any[]) => mockDeleteClaim(...args),
  revokeHouseRoles: (...args: any[]) => mockRevokeHouseRoles(...args),
}));

// ─── util/date ────────────────────────────────────────────────────────────────
jest.mock("../../util/date", () => ({
  getCurrentTime: jest.fn(() => "2026-02-23T00:00:00Z"),
  getTodaysDate: jest.fn(() => "2026-02-23"),
}));

// ─── Now import the module under test ─────────────────────────────────────────
import {
  notify,
  notifyNewHouseCreated,
  onHouseDeleted,
  sendContactEmail,
  sendSubscriptionUpdateEmail,
  reportBug,
  submitFeedback,
  setHouseSubscriptionStatusOnCreate,
} from "../../triggers/firestore";
import { logger } from "firebase-functions";
import { onDocumentWritten } from "firebase-functions/v2/firestore";

// Captured at load time: clearMocks wipes mock.calls before every test.
const guestWriteRegistration = (onDocumentWritten as jest.Mock).mock.calls.find(
  (c) => typeof c[0] === "object" && c[0].document === "guests/{guestId}",
);

// ─── Event helpers ────────────────────────────────────────────────────────────

/** Simulates an onDocumentCreated / onDocumentDeleted event. */
const makeEvent = (
  docData: any,
  docId = "doc-1",
  extraParams: Record<string, string> = {},
) => ({
  data: {
    data: () => docData,
    id: docId,
    ref: { path: `collection/${docId}` },
  },
  params: { ...extraParams },
});

/** Simulates an onDocumentUpdated event (before/after snapshots). */
const makeUpdatedEvent = (
  beforeData: any,
  afterData: any,
  extraParams: Record<string, string> = {},
) => ({
  data: {
    before: { data: () => beforeData, exists: beforeData !== null },
    after: { data: () => afterData, exists: afterData !== null },
    ref: { path: "collection/doc-1" },
  },
  params: { ...extraParams },
});

/** Simulates an onDocumentWritten event (create, update, or delete). */
const makeWrittenEvent = (
  beforeData: any,
  afterData: any,
  guestId = "guest-1",
) => ({
  data: {
    before: { data: () => beforeData, exists: beforeData !== null },
    after: { data: () => afterData, exists: afterData !== null },
  },
  params: { guestId },
});

// ─── Tests ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  mockReadRoleTier.mockResolvedValue(null);
  mockLiveClaims.mockResolvedValue({});
  mockAdminsGet.mockResolvedValue({ docs: [] });
  mockHouseDocGet.mockResolvedValue({ exists: true, data: () => ({ ownerId: "owner-uid" }) });
  mockBatchCommit.mockResolvedValue(undefined);
});

// ─── notify ───────────────────────────────────────────────────────────────────

describe("notify", () => {
  it("calls sendNotification with the correct recipient, title, and body", async () => {
    const event = makeEvent({
      userId: "user-42",
      message: "Hello there",
      subject: "Test Subject",
      type: "",
    });

    await (notify as Function)(event);

    expect(mockSendNotification).toHaveBeenCalledTimes(1);
    expect(mockSendNotification).toHaveBeenCalledWith({
      recipientId: "user-42",
      body: "Hello there",
      title: "Test Subject",
    });
  });

  it("a staff dispute notice opens the house's disputes on tap", async () => {
    const event = makeEvent({
      userId: "manager-uid",
      houseId: "h1",
      message: "A chore completion has been disputed.",
      subject: "Activity Disputed",
      type: "dispute",
      adminNotification: true,
    });
    await (notify as Function)(event);
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.objectContaining({ target: { screen: "houseDisputes", houseId: "h1" } }),
    );
  });

  it("a new application opens the application list on tap", async () => {
    const event = makeEvent({
      userId: "owner-uid",
      houseId: "h1",
      subject: "New Application Received",
      type: "application-received",
    });
    await (notify as Function)(event);
    expect(mockSendNotification).toHaveBeenCalledWith(
      expect.objectContaining({ target: { screen: "applicationList", houseId: "h1" } }),
    );
  });

  it("a resident's dispute notice and other types carry no tap target", async () => {
    for (const data of [
      { userId: "resident-uid", houseId: "h1", type: "dispute", adminNotification: false },
      { userId: "u1", houseId: "h1", type: "invite" },
    ]) {
      mockSendNotification.mockClear();
      await (notify as Function)(makeEvent(data));
      expect(mockSendNotification.mock.calls[0][0].target).toBeUndefined();
    }
  });

  it("returns early when event.data is missing", async () => {
    const event = { data: undefined, params: {} };
    await (notify as Function)(event);
    expect(mockSendNotification).not.toHaveBeenCalled();
  });

  it("uses empty strings when message and subject are undefined", async () => {
    const event = makeEvent({ userId: "user-1" });
    await (notify as Function)(event);
    expect(mockSendNotification).toHaveBeenCalledWith({
      recipientId: "user-1",
      body: "",
      title: "",
    });
  });
});

// ─── notifyNewHouseCreated ────────────────────────────────────────────────────

describe("notifyNewHouseCreated", () => {
  it("sends an email when a new house is created", async () => {
    const event = makeEvent({
      name: "Sunrise House",
      id: "house-99",
      superAdminId: "admin-1",
      createdDate: "2026-02-23",
    });

    await (notifyNewHouseCreated as Function)(event);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const callArg = mockSendEmail.mock.calls[0][0];
    expect(callArg.subject).toBe("New house created");
    expect(callArg.to).toBe("admin@regroup-app.com");
    expect(callArg.text).toContain("Sunrise House");
    expect(callArg.text).toContain("house-99");
    expect(callArg.text).toContain("admin-1");
  });

  it("reports createdAt for server-created houses, falling back to createdDate", async () => {
    await (notifyNewHouseCreated as Function)(
      makeEvent({ name: "N", id: "h", createdAt: "2026-10-20T00:00:00.000Z" }),
    );
    expect(mockSendEmail.mock.calls[0][0].text).toContain("2026-10-20T00:00:00.000Z");
    await (notifyNewHouseCreated as Function)(
      makeEvent({ name: "N", id: "h", createdDate: "2026-02-23" }),
    );
    expect(mockSendEmail.mock.calls[1][0].text).toContain("2026-02-23");
  });

  it("exports the house tombstone trigger alongside the other firestore triggers", () => {
    expect(typeof onHouseDeleted).toBe("function");
  });

  it("returns early and does not send an email when event.data is missing", async () => {
    const event = { data: undefined, params: {} };
    await (notifyNewHouseCreated as Function)(event);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ─── sendContactEmail ─────────────────────────────────────────────────────────

describe("sendContactEmail", () => {
  // Moved to triggers/firestore/contactEmail.ts (S6), still exported here;
  // its full suite is __tests__/triggers/contactEmail.test.ts.
  it("sends an email and updates the contact document", async () => {
    const doc = {
      name: "Jane Doe",
      email: "jane@example.com",
      message: "I need help",
      subject: "Support Request",
    };
    mockContactGet.mockResolvedValue({ exists: true, data: () => doc });
    mockSendEmail.mockResolvedValueOnce(true);
    const event = makeEvent(doc, "contact-1", { contactId: "contact-1" });

    await (sendContactEmail as Function)(event);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const emailArg = mockSendEmail.mock.calls[0][0];
    expect(emailArg.subject).toBe("Regroup contact form: Support Request");
    expect(emailArg.replyTo).toBe("jane@example.com");
    expect(emailArg.text).toContain("Jane Doe");
    expect(emailArg.text).toContain("jane@example.com");
    expect(emailArg.text).toContain("I need help");

    const [contactId, lastPatch] = mockUpdateContact.mock.calls.at(-1)!;
    expect(contactId).toBe("contact-1");
    expect(lastPatch).toMatchObject({ emailStatus: "sent" });
  });

  it("returns early when event.data is missing", async () => {
    const event = { data: undefined, params: { contactId: "c-1" } };
    await (sendContactEmail as Function)(event);
    expect(mockSendEmail).not.toHaveBeenCalled();
    expect(mockUpdateContact).not.toHaveBeenCalled();
  });
});

// ─── sendSubscriptionUpdateEmail ──────────────────────────────────────────────

describe("sendSubscriptionUpdateEmail", () => {
  it("sends an email when subscription status changes", async () => {
    const before = {
      id: "user-7",
      subscriptionMetadata: { status: "inactive" },
    };
    const after = { id: "user-7", subscriptionMetadata: { status: "active" } };
    const event = makeUpdatedEvent(before, after);

    await (sendSubscriptionUpdateEmail as Function)(event);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const emailArg = mockSendEmail.mock.calls[0][0];
    expect(emailArg.subject).toBe("User subscription changed");
    expect(emailArg.text).toContain("user-7");
    expect(emailArg.text).toContain("inactive");
    expect(emailArg.text).toContain("active");
  });

  it("does not send an email when subscription status is unchanged", async () => {
    const before = { id: "user-7", subscriptionMetadata: { status: "active" } };
    const after = { id: "user-7", subscriptionMetadata: { status: "active" } };
    const event = makeUpdatedEvent(before, after);

    await (sendSubscriptionUpdateEmail as Function)(event);

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns early when event.data is missing", async () => {
    const event = { data: undefined, params: {} };
    await (sendSubscriptionUpdateEmail as Function)(event);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("returns early when before snapshot is missing", async () => {
    const event = makeUpdatedEvent(null, {
      id: "user-7",
      subscriptionMetadata: { status: "active" },
    });
    // Simulate missing before by making data() return undefined
    (event.data as any).before.data = () => undefined;
    await (sendSubscriptionUpdateEmail as Function)(event);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ─── reportBug ────────────────────────────────────────────────────────────────

describe("reportBug", () => {
  it("sends an email when a new bug report is created", async () => {
    const event = makeEvent({
      description: "App crashes on startup",
      reporter: "user-5",
      id: "bug-10",
      createdDate: "2026-02-23",
    });

    await (reportBug as Function)(event);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const emailArg = mockSendEmail.mock.calls[0][0];
    expect(emailArg.subject).toBe("New bug report");
    expect(emailArg.text).toContain("App crashes on startup");
    expect(emailArg.text).toContain("user-5");
    expect(emailArg.text).toContain("bug-10");
  });

  it("returns early when event.data is missing", async () => {
    const event = { data: undefined, params: {} };
    await (reportBug as Function)(event);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ─── submitFeedback ───────────────────────────────────────────────────────────

describe("submitFeedback", () => {
  it("sends an email when new feedback is submitted", async () => {
    const event = makeEvent({
      description: "Love the new dashboard!",
      reviewer: "user-3",
      id: "feedback-5",
      createdDate: "2026-02-23",
      type: "app",
      houseId: "house-1",
    });

    await (submitFeedback as Function)(event);

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const emailArg = mockSendEmail.mock.calls[0][0];
    expect(emailArg.subject).toBe("New feedback");
    expect(emailArg.text).toContain("Love the new dashboard!");
    expect(emailArg.text).toContain("user-3");
    expect(emailArg.text).toContain("feedback-5");
  });

  it("returns early when event.data is missing", async () => {
    const event = { data: undefined, params: {} };
    await (submitFeedback as Function)(event);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

// ─── onGuestWrite — EES recalculation detail ─────────────────────────────────

describe("onGuestWrite (EES recalculation)", () => {
  let onGuestWrite: Function;
  beforeAll(() => {
    onGuestWrite = require("../../triggers/firestore").onGuestWrite;
  });

  const activeGuest = {
    houseId: "house-1",
    status: "active",
    moveOutDate: undefined,
  };
  const inactiveGuest = { houseId: "house-1", status: "inactive" };
  const expelledGuest = {
    houseId: "house-1",
    status: "expelled",
    moveOutDate: "2026-01-01",
  };

  // Every EES update is conditioned on the record being unchanged since read.
  const PRECONDITION = { lastUpdateTime: expect.anything() };

  // Guest doc i gets id guest-<i>; EES record i belongs to guest-<i> unless
  // it names a guestId. The re-split writes only counted guests' records.
  function makeGuestSnap(guests: any[]) {
    return {
      docs: guests.map((d, i) => ({ id: `guest-${i}`, data: () => d })),
    };
  }

  function makeEesSnap(records: any[]) {
    return {
      empty: records.length === 0,
      docs: records.map((r, i) => {
        const data = { guestId: `guest-${i}`, ...r };
        return {
          data: () => data,
          ref: { id: `ees-${i}` },
          updateTime: { ut: `ees-${i}` },
        };
      }),
    };
  }

  it("recalculates EES when a guest is updated", async () => {
    mockGuestsGet.mockResolvedValue(makeGuestSnap([activeGuest, activeGuest]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 200, paid: false }]),
    );

    const event = makeWrittenEvent(activeGuest, { ...activeGuest, step: 2 });
    await onGuestWrite(event);

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 100,
      residentCount: 2,
    }, PRECONDITION);
    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
  });

  it("excludes inactive and expelled guests from the active count", async () => {
    mockGuestsGet.mockResolvedValue(
      makeGuestSnap([activeGuest, inactiveGuest, expelledGuest]),
    );
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 100, paid: false }]),
    );

    const event = makeWrittenEvent(activeGuest, activeGuest);
    await onGuestWrite(event);

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 100,
      residentCount: 1,
    }, PRECONDITION);
  });

  it("uses the before snapshot houseId on a delete event", async () => {
    mockGuestsGet.mockResolvedValue(makeGuestSnap([activeGuest]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 50, paid: false }]),
    );

    const event = makeWrittenEvent(activeGuest, null);
    await onGuestWrite(event);

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 50,
      residentCount: 1,
    }, PRECONDITION);
  });

  it("returns early when no EES records exist for the current week", async () => {
    mockGuestsGet.mockResolvedValue(makeGuestSnap([activeGuest]));
    mockEesGet.mockResolvedValue(makeEesSnap([]));

    const event = makeWrittenEvent(activeGuest, activeGuest);
    await onGuestWrite(event);

    expect(mockBatchCommit).not.toHaveBeenCalled();
  });

  it("returns early when activeCount is zero", async () => {
    mockGuestsGet.mockResolvedValue(
      makeGuestSnap([inactiveGuest, expelledGuest]),
    );

    const event = makeWrittenEvent(activeGuest, activeGuest);
    await onGuestWrite(event);

    expect(mockEesGet).not.toHaveBeenCalled();
    expect(mockBatchCommit).not.toHaveBeenCalled();
  });

  it("returns early when event data is entirely missing", async () => {
    const event = { data: undefined, params: { guestId: "g-1" } };
    await onGuestWrite(event);
    expect(mockGuestsGet).not.toHaveBeenCalled();
  });

  it("re-throws on Firestore failure so Firebase can retry", async () => {
    mockGuestsGet.mockRejectedValue(new Error("Firestore unavailable"));

    const event = makeWrittenEvent(activeGuest, activeGuest);
    await expect(onGuestWrite(event)).rejects.toThrow("Firestore unavailable");
  });

  // A signed-in user could create a guest doc in any house with their own
  // userId. Such a "ghost" has no guest claim for the house (claims are set
  // server-side only), so it must not change real residents' EES share.
  it("ignores a guest doc whose account holds no claim for the house", async () => {
    const resident1 = { ...activeGuest, userId: "resident-1" };
    const resident2 = { ...activeGuest, userId: "resident-2" };
    const ghost = { ...activeGuest, userId: "stranger" };
    mockGetUsers.mockImplementationOnce(async (ids: { uid: string }[]) => ({
      users: ids.map((i) => ({
        uid: i.uid,
        customClaims:
          i.uid === "stranger"
            ? { guest: { "house-2": true } }
            : { guest: { "house-1": true } },
      })),
      notFound: [],
    }));
    mockGuestsGet.mockResolvedValue(
      makeGuestSnap([resident1, resident2, ghost]),
    );
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 300, paid: false }]),
    );

    await onGuestWrite(makeWrittenEvent(null, ghost));

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 150,
      residentCount: 2,
    }, PRECONDITION);
  });

  it("ignores a guest doc whose account no longer exists", async () => {
    const resident = { ...activeGuest, userId: "resident-1" };
    const orphan = { ...activeGuest, userId: "deleted-user" };
    mockGetUsers.mockImplementationOnce(async () => ({
      users: [
        { uid: "resident-1", customClaims: { guest: { "house-1": true } } },
      ],
      notFound: [{ uid: "deleted-user" }],
    }));
    mockGuestsGet.mockResolvedValue(makeGuestSnap([resident, orphan]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 120, paid: false }]),
    );

    await onGuestWrite(makeWrittenEvent(resident, resident));

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 120,
      residentCount: 1,
    }, PRECONDITION);
  });

  it("does not touch EES records when only ghost docs remain", async () => {
    const ghost = { ...activeGuest, userId: "stranger" };
    mockGetUsers.mockImplementationOnce(async () => ({
      users: [{ uid: "stranger", customClaims: {} }],
      notFound: [],
    }));
    mockGuestsGet.mockResolvedValue(makeGuestSnap([ghost]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 300, paid: false }]),
    );

    await onGuestWrite(makeWrittenEvent(null, ghost));

    expect(mockBatchCommit).not.toHaveBeenCalled();
  });

  // The app's EES records (mobile createEESRecords) store a per-resident
  // amount but no totalExpenses. Reading the missing field as 0 zeroed every
  // unpaid record of the week on any guest write.
  it("leaves amounts alone when the week's records carry no totalExpenses", async () => {
    mockGuestsGet.mockResolvedValue(makeGuestSnap([activeGuest, activeGuest]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([
        { houseId: "house-1", amount: 75, paid: false },
        { houseId: "house-1", amount: 75, paid: false },
      ]),
    );

    await onGuestWrite(makeWrittenEvent(activeGuest, { ...activeGuest, step: 2 }));

    expect(mockBatchUpdate).not.toHaveBeenCalled();
    expect(mockBatchCommit).not.toHaveBeenCalled();
  });

  it("still applies a recorded totalExpenses of 0", async () => {
    mockGuestsGet.mockResolvedValue(makeGuestSnap([activeGuest]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 0, paid: false }]),
    );

    await onGuestWrite(makeWrittenEvent(activeGuest, activeGuest));

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 0,
      residentCount: 1,
    }, PRECONDITION);
  });

  it("writes only the counted residents' records, leaving a ghost's record alone", async () => {
    const resident = { ...activeGuest, userId: "resident-1" };
    const ghost = { ...activeGuest, userId: "stranger" };
    mockGetUsers.mockImplementationOnce(async () => ({
      users: [
        { uid: "resident-1", customClaims: { guest: { "house-1": true } } },
        { uid: "stranger", customClaims: {} },
      ],
      notFound: [],
    }));
    mockGuestsGet.mockResolvedValue(makeGuestSnap([resident, ghost]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([
        { houseId: "house-1", totalExpenses: 300, paid: false },
        { houseId: "house-1", totalExpenses: 300, paid: false, amount: 150 },
      ]),
    );

    await onGuestWrite(makeWrittenEvent(resident, resident));

    expect(mockBatchUpdate.mock.calls.map((c) => c[0].id)).toEqual(["ees-0"]);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      { id: "ees-0" },
      { amount: 300, residentCount: 1 },
      { lastUpdateTime: { ut: "ees-0" } },
    );
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining("left 1 unpaid record(s) untouched"),
    );
  });

  it("leaves a duplicate doc's record alone and bills the account once", async () => {
    const resident = { ...activeGuest, userId: "resident-1" };
    mockGuestsGet.mockResolvedValue(makeGuestSnap([resident, resident]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([
        { houseId: "house-1", totalExpenses: 90, paid: false },
        { houseId: "house-1", totalExpenses: 90, paid: false },
      ]),
    );

    await onGuestWrite(makeWrittenEvent(resident, resident));

    expect(mockBatchUpdate.mock.calls.map((c) => c[0].id)).toEqual(["ees-0"]);
    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 90,
      residentCount: 1,
    }, PRECONDITION);
  });

  it("rounds the share to cents the way mobile calculateEES does", async () => {
    mockGuestsGet.mockResolvedValue(
      makeGuestSnap([activeGuest, activeGuest, activeGuest]),
    );
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 100, paid: false }]),
    );

    await onGuestWrite(makeWrittenEvent(activeGuest, activeGuest));

    expect(mockBatchUpdate).toHaveBeenCalledWith(expect.anything(), {
      amount: 33.33,
      residentCount: 3,
    }, PRECONDITION);
  });

  it("skips an event older than the retry cutoff without throwing", async () => {
    const event = {
      ...makeWrittenEvent(activeGuest, activeGuest, "guest-old"),
      id: "evt-1",
      time: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString(),
    };

    await expect(onGuestWrite(event)).resolves.toBeUndefined();

    expect(mockGuestsGet).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("older than"),
      { guestId: "guest-old", eventId: "evt-1", ageMinutes: 420 },
    );
  });

  it("processes a recent event normally", async () => {
    mockGuestsGet.mockResolvedValue(makeGuestSnap([activeGuest]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 40, paid: false }]),
    );
    const event = {
      ...makeWrittenEvent(activeGuest, activeGuest),
      time: new Date(Date.now() - 60 * 1000).toISOString(),
    };

    await onGuestWrite(event);

    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
  });

  it("re-throws when the claim lookup fails so Firebase can retry", async () => {
    mockGetUsers.mockRejectedValueOnce(new Error("Auth unavailable"));
    const resident = { ...activeGuest, userId: "resident-1" };
    mockGuestsGet.mockResolvedValue(makeGuestSnap([resident]));
    mockEesGet.mockResolvedValue(
      makeEesSnap([{ houseId: "house-1", totalExpenses: 100, paid: false }]),
    );

    await expect(
      onGuestWrite(makeWrittenEvent(resident, resident)),
    ).rejects.toThrow("Auth unavailable");
    expect(mockBatchCommit).not.toHaveBeenCalled();
  });
});

describe("onGuestWrite registration", () => {
  it("is registered with retry, so a re-thrown EES failure is redelivered", () => {
    expect(guestWriteRegistration).toBeDefined();
    expect(guestWriteRegistration![0]).toEqual({
      document: "guests/{guestId}",
      retry: true,
    });
  });
});

// ─── onGuestWrite (merged) ────────────────────────────────────────────────────
// These tests will fail until Task 3 implements the export.

describe("onGuestWrite (merged handler)", () => {
  const guest = { userId: "user-1", houseId: "house-1", status: "active" };

  beforeEach(() => {
    mockDeleteClaim
      .mockResolvedValueOnce({ guest: [] })
      .mockResolvedValueOnce({ admin: [] });
    mockGuestsGet.mockResolvedValue({ docs: [{ data: () => guest }] });
    mockEesGet.mockResolvedValue({ empty: true, docs: [] });
  });

  it("runs EES recalculation on a create event", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    const event = makeWrittenEvent(null, guest);

    await (onGuestWrite as Function)(event);

    expect(mockGuestsGet).toHaveBeenCalledTimes(1);
    expect(mockDeleteClaim).not.toHaveBeenCalled();
  });

  it("runs EES recalculation on an update event", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    const event = makeWrittenEvent(guest, { ...guest, step: 2 });

    await (onGuestWrite as Function)(event);

    expect(mockGuestsGet).toHaveBeenCalledTimes(1);
    expect(mockDeleteClaim).not.toHaveBeenCalled();
  });

  it("runs both EES recalculation and auth cleanup on a delete event", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockEesGet.mockResolvedValue({
      empty: false,
      docs: [{ data: () => ({ totalExpenses: 100, paid: false }), ref: {} }],
    });
    const event = makeWrittenEvent(guest, null);

    await (onGuestWrite as Function)(event);

    expect(mockGuestsGet).toHaveBeenCalledTimes(1);
    // One read-modify-write of the claims (util/claims revokeHouseRoles),
    // removing both roles for the house.
    expect(mockRevokeHouseRoles).toHaveBeenCalledTimes(1);
    expect(mockRevokeHouseRoles).toHaveBeenCalledWith("user-1", ["house-1"], [
      "guest",
      "admin",
    ]);
  });

  // Cleanup and EES still run independently, but with retry: true a failure
  // in either now re-throws so the event is redelivered. Both steps re-read
  // current state, so the redelivery is safe.
  it("still runs EES if auth cleanup fails on delete, then re-throws for retry", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockRevokeHouseRoles.mockRejectedValueOnce(new Error("Auth service down"));
    mockGuestsGet.mockResolvedValue({ docs: [{ data: () => guest }] });
    mockEesGet.mockResolvedValue({ empty: true, docs: [] });

    const event = makeWrittenEvent(guest, null);
    await expect((onGuestWrite as Function)(event)).rejects.toThrow("Auth service down");
    expect(mockGuestsGet).toHaveBeenCalledTimes(1);
  });

  it("still runs auth cleanup if EES fails on delete, then re-throws for retry", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockGuestsGet.mockReset();
    mockGuestsGet.mockRejectedValue(new Error("Firestore down"));

    const event = makeWrittenEvent(guest, null);
    await expect((onGuestWrite as Function)(event)).rejects.toThrow("Firestore down");
    expect(mockRevokeHouseRoles).toHaveBeenCalledTimes(1);
  });

  it("keeps the claims when the account still has another guest doc in the house", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockGuestsByUserGet.mockResolvedValueOnce({
      docs: [{ id: "readded", data: () => ({ userId: "user-1", houseId: "house-1" }) }],
    });

    await (onGuestWrite as Function)(makeWrittenEvent(guest, null));

    expect(mockRevokeHouseRoles).not.toHaveBeenCalled();
  });

  it("an admins doc listing the house no longer keeps the admin claim (clients write admins docs)", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockAdminsGet.mockResolvedValue({
      docs: [{ id: "a1", data: () => ({ userId: "user-1", houseIds: ["house-1"] }) }],
    });

    await (onGuestWrite as Function)(makeWrittenEvent(guest, null));

    expect(mockRevokeHouseRoles).toHaveBeenCalledWith("user-1", ["house-1"], ["guest", "admin"]);
    expect(mockRecordRoleRevoke).toHaveBeenCalledWith("house-1", "user-1", "admin");
  });

  it("keeps the admin claim of a superAdmin co-owner (live claim)", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockLiveClaims.mockResolvedValueOnce({ superAdmin: { "house-1": true } });
    await (onGuestWrite as Function)(makeWrittenEvent(guest, null));
    expect(mockRevokeHouseRoles).toHaveBeenLastCalledWith("user-1", ["house-1"], ["guest"]);
  });

  it("keeps the admin claim for a manager role record, or for the house owner", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    mockReadRoleTier.mockResolvedValueOnce("manager");
    await (onGuestWrite as Function)(makeWrittenEvent(guest, null));
    expect(mockRevokeHouseRoles).toHaveBeenLastCalledWith("user-1", ["house-1"], ["guest"]);

    // The house owner: the primary owner record (tier owner), never ownerId.
    mockReadRoleTier.mockResolvedValueOnce("owner");
    await (onGuestWrite as Function)(makeWrittenEvent(guest, null));
    expect(mockRevokeHouseRoles).toHaveBeenLastCalledWith("user-1", ["house-1"], ["guest"]);
    expect(mockRecordRoleRevoke).not.toHaveBeenCalledWith("house-1", "user-1", "admin");
  });

  it("still revokes on a delete event delivered past the retry cutoff, but skips EES", async () => {
    const { onGuestWrite } = require("../../triggers/firestore");
    const event = {
      ...makeWrittenEvent(guest, null, "late-guest"),
      id: "evt-late",
      time: new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString(),
    };

    await (onGuestWrite as Function)(event);

    expect(mockRevokeHouseRoles).toHaveBeenCalledWith("user-1", ["house-1"], [
      "guest",
      "admin",
    ]);
    expect(mockGuestsGet).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      "onGuestWrite: late departure event; claims cleanup still runs",
      expect.objectContaining({ guestId: "late-guest", eventId: "evt-late" }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// setHouseSubscriptionStatusOnCreate
//
// The only path that sets an INITIAL house subscription status. No Stripe webhook
// fires on subscription creation, and createOperatorSubscription cannot write it
// because houses do not exist at checkout time.
// ─────────────────────────────────────────────────────────────────────────────
describe("setHouseSubscriptionStatusOnCreate", () => {
  const mockRefUpdate = jest.fn();

  const event = (house: Record<string, unknown>) => ({
    params: { houseId: "house-1" },
    data: { data: () => house, ref: { update: mockRefUpdate } },
  });

  const operatorWith = (status?: string) => ({
    id: "op-1",
    subscriptionMetadata: status === undefined ? undefined : { status },
  });

  beforeEach(() => {
    mockRefUpdate.mockReset().mockResolvedValue(undefined);
    mockGetUser.mockReset();
  });

  it.each([
    ["active", "active"],
    ["trialing", "trialing"],
    ["past_due", "past_due"],
    ["unpaid", "unpaid"],
    ["canceled", "canceled"],
  ])("stamps %s from the operator as %s", async (operator, expected) => {
    mockGetUser.mockResolvedValue(operatorWith(operator));

    await (setHouseSubscriptionStatusOnCreate as any)(
      event({ superAdminId: "op-1" }),
    );

    expect(mockRefUpdate).toHaveBeenCalledWith({
      subscriptionStatus: expected,
    });
  });

  it("maps 'cancelling' to active — set to cancel at period end but still live", async () => {
    // cancelling is not a terminal state: the subscription still bills and the
    // operator keeps access until the period ends.
    mockGetUser.mockResolvedValue(operatorWith("cancelling"));

    await (setHouseSubscriptionStatusOnCreate as any)(
      event({ superAdminId: "op-1" }),
    );

    expect(mockRefUpdate).toHaveBeenCalledWith({ subscriptionStatus: "active" });
  });

  it("falls back to ownerId when superAdminId is absent", async () => {
    mockGetUser.mockResolvedValue(operatorWith("active"));

    await (setHouseSubscriptionStatusOnCreate as any)(
      event({ ownerId: "op-1" }),
    );

    expect(mockGetUser).toHaveBeenCalledWith("op-1");
    expect(mockRefUpdate).toHaveBeenCalledWith({ subscriptionStatus: "active" });
  });

  it("denies and logs an error when the operator has no subscription", async () => {
    // Invariant: a house may only exist once the operator has a subscription,
    // even a trialing one. Reaching here is a signup-funnel bug, not a state to
    // model — deny, and make it loud.
    mockGetUser.mockResolvedValue(operatorWith(undefined));

    await (setHouseSubscriptionStatusOnCreate as any)(
      event({ superAdminId: "op-1" }),
    );

    expect(mockRefUpdate).toHaveBeenCalledWith({
      subscriptionStatus: "canceled",
    });
    expect(logger.error).toHaveBeenCalledWith(
      "house.created_without_subscription",
      expect.objectContaining({ houseId: "house-1", operatorId: "op-1" }),
    );
  });

  it("denies and logs when an unrecognized operator status appears", async () => {
    mockGetUser.mockResolvedValue(operatorWith("surprise"));

    await (setHouseSubscriptionStatusOnCreate as any)(
      event({ superAdminId: "op-1" }),
    );

    expect(mockRefUpdate).toHaveBeenCalledWith({
      subscriptionStatus: "canceled",
    });
  });

  it("writes nothing when the house has no operator at all", async () => {
    await (setHouseSubscriptionStatusOnCreate as any)(event({}));

    expect(mockRefUpdate).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      "house.created_without_operator",
      expect.objectContaining({ houseId: "house-1" }),
    );
  });
});
