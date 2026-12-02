// src/__tests__/util/notifications.test.ts

const mockSendEachForMulticast = jest.fn();
const mockMessagingSend = jest.fn();
const mockMessaging = jest.fn(() => ({
  sendEachForMulticast: mockSendEachForMulticast,
  send: mockMessagingSend,
}));
const mockUserDocUpdate = jest.fn();

// Per-doc Firestore get mocks: keyed by `${collection}/${id}`.
const docGetMocks: Record<string, jest.Mock> = {};
const getDocGetMock = (collection: string, id: string): jest.Mock => {
  const key = `${collection}/${id}`;
  if (!docGetMocks[key]) {
    docGetMocks[key] = jest.fn();
  }
  return docGetMocks[key];
};
// house-roles/{houseId}_{uid} records, shaped as recordRoleGrant writes them.
let roleRecords: { id: string; data: Record<string, unknown> }[] = [];
const seedRole = (houseId: string, uid: string, tier: string) =>
  roleRecords.push({ id: `${houseId}_${uid}`, data: { houseId, tier } });
const mockFirestoreCollection = jest.fn((collection: string) => ({
  doc: jest.fn((id: string) => ({ get: getDocGetMock(collection, id) })),
  where: jest.fn((field: string, _op: string, value: unknown) => ({
    get: jest.fn(async () => ({
      docs: roleRecords
        .filter((r) => collection === "house-roles" && r.data[field] === value)
        .map((r) => ({ id: r.id, data: () => r.data })),
    })),
  })),
}));
const mockFirestore = jest.fn(() => ({ collection: mockFirestoreCollection }));

jest.mock("firebase-admin", () => ({
  messaging: mockMessaging,
  firestore: mockFirestore,
  default: { messaging: mockMessaging, firestore: mockFirestore },
  __esModule: true,
}));

const mockGetUser = jest.fn();
const mockAddNotification = jest.fn();
const mockApp = {};

jest.mock("../../api/firestore", () => ({
  getUser: mockGetUser,
  addNotification: mockAddNotification,
  userCollection: {
    doc: jest.fn(() => ({ update: mockUserDocUpdate })),
  },
  app: mockApp,
}));

jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock("../../util/date", () => ({
  getTodaysDate: jest.fn(() => "2026-02-23"),
}));

import {
  sendNotification,
  createInviteNotification,
  sendFcmToHouseAdmins,
} from "../../util/notifications";
import { userCollection } from "../../api/firestore";

beforeEach(() => {
  jest.clearAllMocks();
  // Reset per-doc Firestore mocks between tests
  Object.keys(docGetMocks).forEach((k) => delete docGetMocks[k]);
  roleRecords = [];
});

// ---------------------------------------------------------------------------
// sendNotification
// ---------------------------------------------------------------------------
describe("sendNotification", () => {
  const baseUser = { uid: "u1", messagingToken: ["token-abc"] };

  it("calls sendEachForMulticast with the user tokens", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "World" });

    expect(mockSendEachForMulticast).toHaveBeenCalledWith(
      expect.objectContaining({ tokens: ["token-abc"] })
    );
  });

  it("passes the app instance to admin.messaging", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "World" });

    expect(mockMessaging).toHaveBeenCalledWith(mockApp);
  });

  it("embeds title and body in the notifee JSON payload", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    await sendNotification({
      recipientId: "u1",
      title: "Alert",
      body: "Test body",
    });

    const call = mockSendEachForMulticast.mock.calls[0][0];
    const notifee = JSON.parse(call.data.notifee);
    expect(notifee.title).toBe("Alert");
    expect(notifee.body).toBe("Test body");
  });

  it("includes the android channelId in the notifee payload", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "World" });

    const call = mockSendEachForMulticast.mock.calls[0][0];
    const notifee = JSON.parse(call.data.notifee);
    expect(notifee.android).toEqual({
      channelId: "default-channel-id",
      pressAction: { id: "default" },
    });
  });

  // A data-only message shows nothing when the app is in the background: the
  // app's background handler is a no-op, and iOS doesn't deliver data-only
  // pushes to a backgrounded app. The notification block lets the OS show it.
  it("sends a notification block so the OS shows it with the app in the background", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    await sendNotification({
      recipientId: "u1",
      title: "Rent due",
      body: "Pay by Friday",
    });

    const call = mockSendEachForMulticast.mock.calls[0][0];
    expect(call.notification).toEqual({
      title: "Rent due",
      body: "Pay by Friday",
    });
    expect(call.android).toEqual({
      notification: { channelId: "default-channel-id" },
    });
  });

  it("keeps the notifee data so the app shows it in the Android foreground", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    await sendNotification({
      recipientId: "u1",
      title: "Rent due",
      body: "Pay by Friday",
    });

    const call = mockSendEachForMulticast.mock.calls[0][0];
    expect(JSON.parse(call.data.notifee)).toEqual(
      expect.objectContaining({ title: "Rent due", body: "Pay by Friday" })
    );
  });

  it("forwards the optional data field into the notifee payload", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }],
    });

    const extraData = { key: "value" };
    await sendNotification({
      recipientId: "u1",
      title: "Hi",
      body: "World",
      data: extraData,
    });

    const call = mockSendEachForMulticast.mock.calls[0][0];
    const notifee = JSON.parse(call.data.notifee);
    expect(notifee.data).toEqual(extraData);
  });

  it("puts the tap target in the top-level data and in the notifee data", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({ responses: [{ error: null }] });

    await sendNotification({
      recipientId: "u1",
      title: "Activity Disputed",
      body: "Body",
      target: { screen: "houseDisputes", houseId: "h1" },
    });

    const call = mockSendEachForMulticast.mock.calls[0][0];
    expect(call.data).toEqual(
      expect.objectContaining({ screen: "houseDisputes", houseId: "h1" })
    );
    expect(JSON.parse(call.data.notifee).data).toEqual({
      screen: "houseDisputes",
      houseId: "h1",
    });
  });

  it("sends only the notifee data when there is no tap target", async () => {
    mockGetUser.mockResolvedValue(baseUser);
    mockSendEachForMulticast.mockResolvedValue({ responses: [{ error: null }] });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "World" });

    expect(Object.keys(mockSendEachForMulticast.mock.calls[0][0].data)).toEqual([
      "notifee",
    ]);
  });

  it("removes tokens flagged as registration-token-not-registered", async () => {
    mockGetUser.mockResolvedValue({
      uid: "u1",
      messagingToken: ["valid", "invalid"],
    });
    mockSendEachForMulticast.mockResolvedValue({
      responses: [
        { error: null },
        { error: { code: "messaging/registration-token-not-registered" } },
      ],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "Body" });

    expect(mockUserDocUpdate).toHaveBeenCalledWith({
      messagingToken: ["valid"],
    });
  });

  it("removes tokens flagged as invalid-registration-token", async () => {
    mockGetUser.mockResolvedValue({
      uid: "u1",
      messagingToken: ["good", "bad"],
    });
    mockSendEachForMulticast.mockResolvedValue({
      responses: [
        { error: null },
        { error: { code: "messaging/invalid-registration-token" } },
      ],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "Body" });

    expect(mockUserDocUpdate).toHaveBeenCalledWith({
      messagingToken: ["good"],
    });
  });

  it("logs a failed send by error code and device marker, never the token", async () => {
    const { logger } = jest.requireMock("firebase-functions");
    mockGetUser.mockResolvedValue({ uid: "u1", messagingToken: ["secret-device-token"] });
    mockSendEachForMulticast.mockResolvedValue({
      responses: [
        {
          error: {
            code: "messaging/registration-token-not-registered",
            message: "Requested entity was not found.",
          },
        },
      ],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "Body" });

    const logged = JSON.stringify([
      ...logger.info.mock.calls,
      ...logger.warn.mock.calls,
      ...logger.error.mock.calls,
    ]);
    expect(logged).toContain("messaging/registration-token-not-registered");
    expect(logged).not.toContain("secret-device-token");
  });

  it("does not call update when all tokens are valid", async () => {
    mockGetUser.mockResolvedValue({
      uid: "u1",
      messagingToken: ["token1", "token2"],
    });
    mockSendEachForMulticast.mockResolvedValue({
      responses: [{ error: null }, { error: null }],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "Body" });

    expect(mockUserDocUpdate).not.toHaveBeenCalled();
  });

  it("does not throw when user is not found (null)", async () => {
    mockGetUser.mockResolvedValue(null);

    await expect(
      sendNotification({ recipientId: "unknown", title: "Hi", body: "B" })
    ).resolves.toBeUndefined();
  });

  it("does not throw when user is not found (undefined)", async () => {
    mockGetUser.mockResolvedValue(undefined);

    await expect(
      sendNotification({ recipientId: "unknown", title: "Hi", body: "B" })
    ).resolves.toBeUndefined();
  });

  it("does not throw when getUser rejects", async () => {
    mockGetUser.mockRejectedValue(new Error("Firestore unavailable"));

    await expect(
      sendNotification({ recipientId: "u1", title: "Hi", body: "B" })
    ).resolves.toBeUndefined();
  });

  it("calls userCollection.doc with the user uid when removing tokens", async () => {
    mockGetUser.mockResolvedValue({ uid: "u1", messagingToken: ["a", "b"] });
    mockSendEachForMulticast.mockResolvedValue({
      responses: [
        { error: null },
        { error: { code: "messaging/registration-token-not-registered" } },
      ],
    });

    await sendNotification({ recipientId: "u1", title: "Hi", body: "Body" });

    expect(userCollection.doc as jest.Mock).toHaveBeenCalledWith("u1");
  });
});

// ---------------------------------------------------------------------------
// createInviteNotification
// ---------------------------------------------------------------------------
describe("createInviteNotification", () => {
  const fakeUser = { uid: "u2" } as any;
  const fakeInvite = { email: "test@example.com" } as any;

  it("calls addNotification with the correct notification shape", async () => {
    mockAddNotification.mockResolvedValue(undefined);

    await createInviteNotification(fakeUser, fakeInvite);

    expect(mockAddNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u2",
        message: "You have been invited to help manage a home!",
        subject: "Admin Invite",
        type: "invite",
      })
    );
  });

  it("returns the result of addNotification", async () => {
    const sentinel = { id: "notif-123" };
    mockAddNotification.mockResolvedValue(sentinel);

    const result = await createInviteNotification(fakeUser, fakeInvite);

    expect(result).toBe(sentinel);
  });

  it("includes a date in the notification", async () => {
    mockAddNotification.mockResolvedValue(undefined);

    await createInviteNotification(fakeUser, fakeInvite);

    const notification = mockAddNotification.mock.calls[0][0];
    expect(notification.date).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// sendFcmToHouseAdmins
// ---------------------------------------------------------------------------
describe("sendFcmToHouseAdmins", () => {
  // As createHouses writes a house: the owner's uid in superAdminId and
  // ownerId, admins-record ids (never uids) in adminIds / superAdminIds.
  const house = (extra: Record<string, unknown> = {}) => ({
    exists: true,
    data: () => ({
      superAdminId: "owner-uid",
      ownerId: "owner-uid",
      adminIds: ["admins-rec-1"],
      superAdminIds: ["admins-rec-1"],
      ...extra,
    }),
  });
  const userWithTokens = (...tokens: string[]) => ({
    exists: true,
    data: () => ({ messagingToken: tokens }),
  });
  const sentTokens = () =>
    mockMessagingSend.mock.calls.map((c) => c[0].token).sort();

  it("sends to the owner and to a manager from the role records", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    seedRole("house-1", "owner-uid", "owner");
    seedRole("house-1", "manager-uid", "manager");
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("t-owner"),
    );
    getDocGetMock("users", "manager-uid").mockResolvedValue(
      userWithTokens("t-manager"),
    );
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Test Title", "Test Body");

    expect(sentTokens()).toEqual(["t-manager", "t-owner"]);
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "t-manager",
        notification: { title: "Test Title", body: "Test Body" },
      }),
    );
  });

  it("names the android channel the app creates, not one it lacks", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("t-owner"),
    );
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Title", "Body");

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        android: { notification: { channelId: "default-channel-id" } },
      }),
    );
  });

  it("sends once to an owner named by both the role record and superAdminId", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    seedRole("house-1", "owner-uid", "owner");
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("t-owner"),
    );
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Title", "Body");

    expect(mockMessagingSend).toHaveBeenCalledTimes(1);
    expect(getDocGetMock("users", "owner-uid")).toHaveBeenCalledTimes(1);
  });

  it("never addresses an adminIds or superAdminIds entry (admins-record ids, not uids)", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("t-owner"),
    );
    getDocGetMock("users", "admins-rec-1").mockResolvedValue(
      userWithTokens("t-wrong"),
    );
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Title", "Body");

    expect(getDocGetMock("users", "admins-rec-1")).not.toHaveBeenCalled();
    expect(sentTokens()).toEqual(["t-owner"]);
  });

  it("leaves out peer leaders and residents: money pushes go to owners and managers", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    seedRole("house-1", "manager-uid", "manager");
    seedRole("house-1", "peer-uid", "peerLeader");
    seedRole("house-1", "resident-uid", "resident");
    seedRole("house-2", "other-manager-uid", "manager");
    for (const uid of [
      "owner-uid",
      "manager-uid",
      "peer-uid",
      "resident-uid",
      "other-manager-uid",
    ]) {
      getDocGetMock("users", uid).mockResolvedValue(userWithTokens(`t-${uid}`));
    }
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Title", "Body");

    expect(sentTokens()).toEqual(["t-manager-uid", "t-owner-uid"]);
  });

  it("skips a staff member whose user doc is gone and still reaches the rest", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    seedRole("house-1", "removed-uid", "manager");
    seedRole("house-1", "manager-uid", "manager");
    seedRole("house-1", "broken-uid", "not-a-tier");
    getDocGetMock("users", "removed-uid").mockResolvedValue({
      exists: false,
      data: () => undefined,
    });
    getDocGetMock("users", "manager-uid").mockResolvedValue(
      userWithTokens("t-manager"),
    );
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("t-owner"),
    );
    mockMessagingSend.mockResolvedValue({});

    await expect(
      sendFcmToHouseAdmins("house-1", "Title", "Body"),
    ).resolves.toBeUndefined();

    expect(getDocGetMock("users", "broken-uid")).not.toHaveBeenCalled();
    expect(sentTokens()).toEqual(["t-manager", "t-owner"]);
  });

  it("sends the tap target (screen and house) when one is given", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue(userWithTokens("t-owner"));
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Rent Overdue", "Body", "paymentDashboard");

    const sent = mockMessagingSend.mock.calls[0][0];
    // Top level: a tap on the OS-shown push. notifee data: a tap on the one
    // the app shows itself in the Android foreground.
    expect(sent.data).toEqual({
      screen: "paymentDashboard",
      houseId: "house-1",
      notifee: expect.any(String),
    });
    expect(JSON.parse(sent.data.notifee).data).toEqual({
      screen: "paymentDashboard",
      houseId: "house-1",
    });
  });

  it("carries the notifee payload so an Android phone with the app open shows the money push", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue(userWithTokens("t-owner"));
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins(
      "house-1",
      "Rent Payment Received",
      "$100.00 received",
      "paymentDashboard"
    );

    const notifee = JSON.parse(mockMessagingSend.mock.calls[0][0].data.notifee);
    expect(notifee).toEqual({
      title: "Rent Payment Received",
      body: "$100.00 received",
      data: { screen: "paymentDashboard", houseId: "house-1" },
      android: { channelId: "default-channel-id", pressAction: { id: "default" } },
    });
  });

  it("sends only the notifee data without a tap target", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue(userWithTokens("t-owner"));
    mockMessagingSend.mockResolvedValue({});

    await sendFcmToHouseAdmins("house-1", "Title", "Body");

    const sent = mockMessagingSend.mock.calls[0][0];
    expect(Object.keys(sent.data)).toEqual(["notifee"]);
    expect(JSON.parse(sent.data.notifee)).toEqual(
      expect.objectContaining({ title: "Title", body: "Body" })
    );
  });

  it("does not throw when the house document does not exist", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue({
      exists: false,
      data: () => undefined,
    });

    await expect(
      sendFcmToHouseAdmins("house-1", "Test Title", "Test Body"),
    ).resolves.not.toThrow();

    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  it("does not throw when the house has no staff records and no superAdminId, and warns", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue({
      exists: true,
      data: () => ({ adminIds: ["admins-rec-1"], superAdminIds: [] }),
    });

    await expect(
      sendFcmToHouseAdmins("house-1", "Test Title", "Test Body"),
    ).resolves.not.toThrow();

    expect(mockMessagingSend).not.toHaveBeenCalled();
    const { logger } = jest.requireMock("firebase-functions");
    expect(logger.warn).toHaveBeenCalledWith("sendFcmToHouseAdmins: no staff to notify", {
      houseId: "house-1",
    });
  });

  it("does not throw when admins have no messagingToken", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue({
      exists: true,
      data: () => ({}),
    });

    await expect(
      sendFcmToHouseAdmins("house-1", "Test Title", "Test Body"),
    ).resolves.not.toThrow();

    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  it("swallows per-token send errors without throwing", async () => {
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("bad-token"),
    );
    mockMessagingSend.mockRejectedValue(new Error("invalid token"));

    await expect(
      sendFcmToHouseAdmins("house-1", "Test Title", "Test Body"),
    ).resolves.not.toThrow();
  });

  it("does not throw when firestore house lookup fails", async () => {
    getDocGetMock("houses", "house-1").mockRejectedValue(
      new Error("firestore down"),
    );

    await expect(
      sendFcmToHouseAdmins("house-1", "Test Title", "Test Body"),
    ).resolves.not.toThrow();
  });

  it("never logs the message text, uids or device tokens", async () => {
    const { logger } = jest.requireMock("firebase-functions");
    getDocGetMock("houses", "house-1").mockResolvedValue(house());
    seedRole("house-1", "manager-uid", "manager");
    getDocGetMock("users", "manager-uid").mockResolvedValue(
      userWithTokens("t-manager"),
    );
    getDocGetMock("users", "owner-uid").mockResolvedValue(
      userWithTokens("t-owner"),
    );
    mockMessagingSend
      .mockRejectedValueOnce(new Error("send failed"))
      .mockResolvedValue({});

    await sendFcmToHouseAdmins(
      "house-1",
      "Rent Payment Received",
      "Resident Jane Doe paid $500.00 rent.",
    );

    const logged = JSON.stringify([
      ...logger.info.mock.calls,
      ...logger.warn.mock.calls,
      ...logger.error.mock.calls,
    ]);
    expect(logged).not.toMatch(/Jane|Doe|500\.00|Rent Payment/);
    expect(logged).not.toMatch(/t-manager|t-owner|manager-uid|owner-uid/);
  });
});
