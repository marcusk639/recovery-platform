/**
 * Comprehensive unit tests for the Stripe webhook handler.
 *
 * Mock strategy:
 *  - stripe: mocked at module level via jest.mock('stripe')
 *  - firebase-admin: mocked at module level
 *  - firebase-functions: mocked to expose config() and logger
 *
 * Each test group stands alone — mocks are reset between tests.
 */

// ---------------------------------------------------------------------------
// Jest module mocks — must be hoisted before imports
// ---------------------------------------------------------------------------

// Firestore mock infrastructure
const mockSet = jest.fn();
const mockEventSet = jest.fn().mockResolvedValue(undefined);
const mockUpdate = jest.fn();
const mockCollection = jest.fn();
const mockRunTransaction = jest.fn();

// FCM mock
const mockMessagingSend = jest.fn();
// A push's message data: exactly the tap target (no other key, so a push that
// names no house really names none) plus the notifee payload
// (util/pushMessage.ts).
const tapData = (target: Record<string, string>) => ({
  ...target,
  notifee: expect.any(String),
});

// Stripe mock
const mockConstructEvent = jest.fn();
const mockChargesRetrieve = jest.fn();
const mockV2AccountsRetrieve = jest.fn();
const mockV1AccountsRetrieve = jest.fn();
const mockSubscriptionsRetrieve = jest.fn();
const mockInvoicesRetrieve = jest.fn();

// ---------------------------------------------------------------------------
// firebase-admin mock
// ---------------------------------------------------------------------------
jest.mock("firebase-admin", () => {
  const firestoreMock = {
    collection: mockCollection,
    runTransaction: mockRunTransaction,
  };
  const firestoreFn = jest.fn(() => firestoreMock);
  // Static FieldValue sentinels used by the webhook handlers.
  (firestoreFn as any).FieldValue = {
    serverTimestamp: jest.fn(() => "__FieldValue.serverTimestamp__"),
    increment: jest.fn((n: number) => ({ __increment: n })),
    delete: jest.fn(() => "__FieldValue.delete__"),
    arrayUnion: jest.fn((...v: unknown[]) => ({ __arrayUnion: v })),
  };
  return {
    initializeApp: jest.fn(),
    app: jest.fn(() => ({})),
    firestore: firestoreFn,
    messaging: jest.fn(() => ({ send: mockMessagingSend })),
  };
});

// ---------------------------------------------------------------------------
// firebase-functions mock
// ---------------------------------------------------------------------------
import { logger } from "firebase-functions";

jest.mock("firebase-functions", () => ({
  config: jest.fn(() => ({
    stripe: {
      secret_key: "sk_test_fake",
      webhook_secret: "whsec_fake",
    },
  })),
  https: {
    onRequest: jest.fn((handler) => handler), // return handler directly for testing
    HttpsError: class HttpsError extends Error {
      constructor(
        public code: string,
        message: string,
      ) {
        super(message);
      }
    },
  },
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// ---------------------------------------------------------------------------
// stripe mock
// ---------------------------------------------------------------------------
jest.mock("stripe", () => {
  return jest.fn().mockImplementation(() => ({
    webhooks: {
      constructEvent: mockConstructEvent,
    },
    charges: {
      retrieve: mockChargesRetrieve,
    },
    // The dispute handler re-reads the dispute; here it is the event's object.
    disputes: {
      retrieve: (..._a: unknown[]) =>
        Promise.resolve(mockConstructEvent.mock.results.at(-1)?.value?.data?.object),
    },
    accounts: { retrieve: mockV1AccountsRetrieve },
    subscriptions: { retrieve: mockSubscriptionsRetrieve },
    invoices: { retrieve: mockInvoicesRetrieve },
    v2: { core: { accounts: { retrieve: mockV2AccountsRetrieve } } },
  }));
});

// ---------------------------------------------------------------------------
// Import after mocks are established
// ---------------------------------------------------------------------------
// Staff recipients come from the house-roles records (util/houseRoleStore).
jest.mock("../util/houseRoleStore", () => ({
  ...jest.requireActual("../util/houseRoleStore"),
  staffUids: jest.fn(async () => []),
}));
import { staffUids } from "../util/houseRoleStore";
import * as functions from "firebase-functions";
import { handleStripeConnectWebhook, stripeWebhook } from "../webhooks/stripeWebhook";
import Stripe from "stripe";

// ---------------------------------------------------------------------------
// Local type alias mirroring the webhook's internal HouseDoc status union
// ---------------------------------------------------------------------------
type HouseStatus =
  | "active"
  | "pending"
  | "restricted"
  | "disconnected"
  | "not_connected";

// ---------------------------------------------------------------------------
// Request / Response helpers
// ---------------------------------------------------------------------------

function makeRequest(
  overrides: Partial<{
    method: string;
    headers: Record<string, string>;
    rawBody: Buffer | string;
    body: unknown;
  }>,
): Record<string, unknown> {
  return {
    method: "POST",
    headers: { "stripe-signature": "valid-sig" },
    rawBody: Buffer.from("{}"),
    body: {},
    ...overrides,
  };
}

function makeResponse(): {
  status: jest.Mock;
  send: jest.Mock;
  statusCode: number;
  body: unknown;
} {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status: jest.fn().mockReturnThis(),
    send: jest.fn().mockReturnThis(),
  };
  res.status.mockImplementation((code: number) => {
    res.statusCode = code;
    return res;
  });
  res.send.mockImplementation((body: unknown) => {
    res.body = body;
    return res;
  });
  return res;
}

// ---------------------------------------------------------------------------
// Firestore mock helpers
// ---------------------------------------------------------------------------

/** Build a Firestore query snap (simulates .where().limit().get()) */
function buildQuerySnap(
  docs: Array<{
    id: string;
    data: () => Record<string, unknown>;
    ref?: { update: jest.Mock; set: jest.Mock };
  }>,
): FirebaseFirestore.QuerySnapshot {
  const builtDocs = docs.map((d) => ({
    id: d.id,
    exists: true,
    data: d.data,
    ref: d.ref ?? {
      update: mockUpdate.mockResolvedValue(undefined),
      set: mockSet.mockResolvedValue(undefined),
    },
  }));
  return {
    empty: builtDocs.length === 0,
    docs: builtDocs,
  } as unknown as FirebaseFirestore.QuerySnapshot;
}

// ---------------------------------------------------------------------------
// sendFcmToHouseAdmins mock helpers
//
// The production `sendFcmToHouseAdmins` (in util/notifications.ts) issues:
//   1. db.collection("houses").doc(houseId).get()
//      → the house doc (its superAdminId; adminIds hold admins-record ids,
//        never uids, and are not read)
//   1b. staffUids(houseId) → the owner/manager uids from house-roles (mocked)
//   2. For each admin uid: db.collection("users").doc(uid).get()
//      → expects a doc with `messagingToken: string[]`
//   3. admin.messaging().send({ token, notification, android })
//
// These helpers let each test scenario wire the house→admin→token lookup
// alongside the scenario's own collection mocks.
// ---------------------------------------------------------------------------

interface HouseAdminMock {
  /** House document for the sendFcmToHouseAdmins lookup. */
  houseDocGet: jest.Mock;
  /**
   * Builds the appropriate user doc for `users.doc(uid).get()`:
   *  - If `uid` is the staff uid staffUids returns, returns a user doc with
   *    `messagingToken: [token]` so sendFcmToHouseAdmins emits FCM.
   *  - Otherwise returns the supplied default (e.g. the guest user doc).
   */
  buildUserDocGet: (
    defaultUserGet: jest.Mock,
  ) => (uid: string) => { get: jest.Mock };
}

function buildHouseAdminMock(
  adminUid: string,
  token: string,
  houseId: string = "house_1",
): HouseAdminMock {
  // Shaped as createHouses writes it: an admins-record id in adminIds.
  const houseDocGet = jest.fn().mockResolvedValue({
    exists: true,
    data: () => ({ adminIds: ["admins_record_1"] }),
  });
  (staffUids as jest.Mock).mockResolvedValue([adminUid]);

  const adminUserDoc = {
    exists: true,
    data: () => ({ messagingToken: [token] }),
  };

  const buildUserDocGet = (defaultUserGet: jest.Mock) => (uid: string) => {
    if (uid === adminUid) {
      return { get: jest.fn().mockResolvedValue(adminUserDoc) };
    }
    return { get: defaultUserGet };
  };

  // Note: houseId is captured for clarity but not currently differentiated —
  // every test scenario uses a single house, so the mock returns the same
  // staff regardless of the houseId passed to doc().
  void houseId;

  return { houseDocGet, buildUserDocGet };
}

// ---------------------------------------------------------------------------
// Stripe event factory helpers
// ---------------------------------------------------------------------------

function makeStripeEvent(
  type: string,
  object: unknown,
  overrides: Partial<Stripe.Event> = {},
): Stripe.Event {
  const event = {
    id: `evt_test_${Math.random().toString(36).slice(2)}`,
    object: "event",
    api_version: "2026-01-28.clover",
    created: Math.floor(Date.now() / 1000),
    data: { object },
    livemode: false,
    pending_webhooks: 0,
    request: null,
    type,
    account: undefined,
    ...overrides,
  };
  return event as unknown as Stripe.Event;
}

function makePaymentIntent(
  overrides: Partial<Stripe.PaymentIntent> = {},
): Stripe.PaymentIntent {
  return {
    id: "pi_test_123",
    object: "payment_intent",
    amount: 100000, // $1000.00
    currency: "usd",
    status: "succeeded",
    metadata: { guestId: "guest_1", houseId: "house_1" },
    last_payment_error: null,
    ...overrides,
  } as unknown as Stripe.PaymentIntent;
}

/**
 * Build an Invoice shape matching the 2026-01-28.clover API:
 * subscription ID lives at invoice.parent.subscription_details.subscription
 */
function makeInvoice(
  overrides: Partial<Record<string, unknown>> = {},
): Stripe.Invoice {
  return {
    id: "in_test_123",
    object: "invoice",
    parent: {
      type: "subscription_details",
      subscription_details: {
        subscription: "sub_test_123",
        metadata: null,
      },
      quote_details: null,
    },
    attempt_count: 1,
    next_payment_attempt: null,
    lines: {
      data: [{ period: { end: Math.floor(Date.now() / 1000) + 2592000 } }],
    },
    ...overrides,
  } as unknown as Stripe.Invoice;
}

/**
 * Build a Subscription shape matching the 2026-01-28.clover API:
 * current_period_end was removed; billing_cycle_anchor is used instead.
 */
function makeSubscription(
  overrides: Partial<Stripe.Subscription> = {},
): Stripe.Subscription {
  return {
    id: "sub_test_123",
    object: "subscription",
    status: "active",
    billing_cycle_anchor: Math.floor(Date.now() / 1000) + 2592000,
    canceled_at: null,
    items: { data: [{ price: { id: "price_starter" } }] },
    metadata: { guestCount: "5" },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

function makeDispute(overrides: Partial<Stripe.Dispute> = {}): Stripe.Dispute {
  return {
    id: "dp_test_123",
    object: "dispute",
    amount: 50000,
    charge: "ch_test_123",
    ...overrides,
  } as unknown as Stripe.Dispute;
}

function makeAccount(overrides: Partial<Stripe.Account> = {}): Stripe.Account {
  return {
    id: "acct_test_123",
    object: "account",
    charges_enabled: true,
    payouts_enabled: true,
    requirements: {
      currently_due: [],
      eventually_due: [],
      disabled_reason: null,
      alternatives: null,
      current_deadline: null,
      errors: [],
      past_due: [],
      pending_verification: [],
    } as unknown as Stripe.Account["requirements"],
    ...overrides,
  } as unknown as Stripe.Account;
}

/**
 * A v2 recipient account as the authoritative read returns it. account.updated
 * is only a trigger now: the handler re-reads this, so the v1 fields on the
 * event payload no longer decide anything.
 */
function makeV2RecipientAccount(
  transfersStatus: "active" | "pending" | "restricted" | "unsupported",
  requirementEntries: Array<{ description: string; deadline: string }> = [],
  id = "acct_test_123",
): Record<string, unknown> {
  return {
    id,
    object: "v2.core.account",
    applied_configurations: ["recipient"],
    configuration: {
      recipient: {
        applied: true,
        capabilities: {
          stripe_balance: {
            stripe_transfers: { status: transfersStatus, status_details: [] },
          },
        },
      },
    },
    requirements: {
      entries: requirementEntries.map((e) => ({
        awaiting_action_from: "user",
        description: e.description,
        errors: [],
        minimum_deadline: { status: e.deadline },
        requested_reasons: [],
      })),
    },
  };
}

function makePayout(overrides: Partial<Stripe.Payout> = {}): Stripe.Payout {
  return {
    id: "po_test_123",
    object: "payout",
    amount: 250000,
    failure_code: "account_closed",
    failure_message: "The bank account has been closed",
    destination: "ba_test_123",
    ...overrides,
  } as unknown as Stripe.Payout;
}

// ---------------------------------------------------------------------------
// Idempotency transaction mock helper
// ---------------------------------------------------------------------------

function setupIdempotencyTransaction(alreadyExists: boolean): void {
  mockRunTransaction.mockImplementation(
    async (fn: (txn: unknown) => Promise<unknown>) => {
      const txn = {
        get: jest.fn().mockResolvedValue({
          exists: alreadyExists,
          // payment_intent.succeeded reads payments/{id}.rentApplied inside its
          // own transaction to make the rentOwed decrement exactly-once.
          get: (_field: string) => undefined,
          data: () => undefined,
        }),
        set: jest.fn(),
        // The rentOwed decrement moved inside a transaction. Delegate to the
        // same doc-level mock the assertions use, dropping the ref argument, so
        // they keep asserting the write itself rather than the mechanism.
        update: (_ref: unknown, data: unknown) => mockUpdate(data),
      };
      return fn(txn);
    },
  );
}

// ---------------------------------------------------------------------------
// beforeEach — reset all mocks
// ---------------------------------------------------------------------------

beforeEach(() => {
  jest.clearAllMocks();
  // The handler resolves its signing secret before verifying and answers 500 when
  // none is configured, so these suites must configure one. constructEvent is
  // mocked and ignores the secret, so without this the endpoint's own
  // configuration would go unexercised.
  // All four signing secrets, as both deployed functions get them. The key is
  // sk_test_, so this is a test-mode deployment: the test secret is the one that
  // verifies and verifyStripeWebhook requires the event's mode to agree with it.
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fake";
  process.env.STRIPE_TEST_WEBHOOK_SECRET = "whsec_test_fake";
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect_fake";
  process.env.STRIPE_CONNECT_TEST_WEBHOOK_SECRET = "whsec_connect_test_fake";


  // Default: successful FCM send
  mockMessagingSend.mockResolvedValue("message-id");

  // Default: stripe charges retrieve returns a charge with metadata
  mockChargesRetrieve.mockResolvedValue({
    id: "ch_test_123",
    payment_intent: "pi_test_123",
    metadata: { houseId: "house_1", guestId: "guest_1" },
  });

  // Default: Stripe's current state is the delivered event's own subscription
  // (the subscription handlers re-read it from Stripe).
  mockSubscriptionsRetrieve.mockImplementation(async (id: string) => {
    const returned = mockConstructEvent.mock.results.filter((r) => r.type === "return");
    const object = returned[returned.length - 1]?.value?.data?.object;
    return object && object.id === id
      ? object
      : { id, status: "active", metadata: {}, items: { data: [] } };
  });

  // The failure handler re-reads the invoice: open (still unpaid) by default.
  mockInvoicesRetrieve.mockImplementation(async (id: string) => ({ id, status: "open" }));

  // Default idempotency: event not yet processed
  setupIdempotencyTransaction(false);
});

// ===========================================================================
// SECTION 1: Signature Verification
// ===========================================================================

describe("Signature Verification", () => {
  test("valid signature processes the event and returns 200", async () => {
    const event = makeStripeEvent(
      "payment_intent.succeeded",
      makePaymentIntent(),
    );
    mockConstructEvent.mockReturnValue(event);

    // Setup Firestore for payment and guest lookup
    mockCollection.mockImplementation((name: string) => {
      if (name === "webhookEvents") {
        return { doc: () => ({ get: jest.fn(), set: jest.fn() }) };
      }
      if (name === "payments") {
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      if (name === "guests") {
        return {
          doc: () => ({
            get: jest.fn().mockResolvedValue({ exists: false }),
            update: mockUpdate,
          }),
        };
      }
      if (name === "users") {
        return {
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(buildQuerySnap([])),
        };
      }
      return {
        doc: () => ({ get: jest.fn().mockResolvedValue({ exists: false }) }),
      };
    });

    const req = makeRequest({});
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(mockConstructEvent).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test("invalid signature returns 400 and does NOT process any event", async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error(
        "No signatures found matching the expected signature for payload",
      );
    });

    const req = makeRequest({});
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith(
      expect.stringContaining("Webhook Error:"),
    );
    // Ensure no Firestore writes happened
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  test("missing stripe-signature header returns 400", async () => {
    const req = makeRequest({ headers: {} });
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith(
      expect.stringContaining("Missing stripe-signature"),
    );
    expect(mockConstructEvent).not.toHaveBeenCalled();
  });

  test("expired timestamp (replay attack) returns 400 and logs the reason", async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error("Timestamp outside the tolerance zone");
    });

    const req = makeRequest({});
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(res.status).toHaveBeenCalledWith(400);

    // Invariant: the response body is a fixed string and never carries Stripe's
    // raw message, which would disclose verification internals to an
    // unauthenticated caller. The specific reason belongs in the log, where an
    // operator can see it and an attacker cannot.
    expect(res.send).toHaveBeenCalledWith(
      expect.not.stringContaining("Timestamp outside"),
    );
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("rejected (signature)"),
      expect.objectContaining({
        errors: expect.arrayContaining([
          expect.stringContaining("Timestamp outside"),
        ]),
      }),
    );
  });

  test("non-POST method returns 405", async () => {
    const req = makeRequest({ method: "GET" });
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(res.status).toHaveBeenCalledWith(405);
    expect(mockConstructEvent).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// SECTION 2: Idempotency
// ===========================================================================

describe("Idempotency", () => {
  test("duplicate event returns 200 without re-writing to Firestore", async () => {
    const event = makeStripeEvent(
      "payment_intent.succeeded",
      makePaymentIntent(),
    );
    mockConstructEvent.mockReturnValue(event);

    // Idempotency: already processed
    setupIdempotencyTransaction(true);

    const req = makeRequest({});
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    // body indicates duplicate
    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ duplicate: true }),
    );
    // No payment writes should have occurred
    expect(mockSet).not.toHaveBeenCalled();
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("first occurrence of event is processed normally", async () => {
    const event = makeStripeEvent(
      "customer.subscription.deleted",
      makeSubscription(),
    );
    mockConstructEvent.mockReturnValue(event);
    setupIdempotencyTransaction(false);

    // Setup sub lookup
    const subRef = {
      update: mockUpdate.mockResolvedValue(undefined),
      set: mockSet.mockResolvedValue(undefined),
    };
    const subSnap = buildQuerySnap([
      {
        id: "sub_doc_1",
        data: () => ({
          houseId: "house_1",
          stripeSubscriptionId: "sub_test_123",
        }),
        ref: subRef,
      },
    ]);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(subSnap) }),
        };
      }
      if (name === "users") {
        return {
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(buildQuerySnap([])),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const req = makeRequest({});
    const res = makeResponse();

    await stripeWebhook(req as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "canceled" }),
    );
  });

  test("concurrent duplicate events: transaction ensures only one write", async () => {
    const event = makeStripeEvent("invoice.payment_succeeded", makeInvoice());
    mockConstructEvent.mockReturnValue(event);

    // First call: event not yet in Firestore → writes idempotency record
    // Second call: event now exists → skips
    let transactionCallCount = 0;
    mockRunTransaction.mockImplementation(
      async (fn: (txn: unknown) => Promise<unknown>) => {
        transactionCallCount++;
        const alreadyExists = transactionCallCount > 1;
        const txn = {
          get: jest.fn().mockResolvedValue({
            exists: alreadyExists,
            // a real DocumentSnapshot always has get(); no status = legacy = done
            get: (_f: string) => undefined,
          }),
          set: jest.fn(),
        };
        return fn(txn);
      },
    );

    mockCollection.mockImplementation(() => ({
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnValue({
        get: jest.fn().mockResolvedValue(buildQuerySnap([])),
      }),
      doc: () => ({ set: jest.fn(), get: jest.fn() }),
    }));

    const req = makeRequest({});
    const res1 = makeResponse();
    const res2 = makeResponse();

    await stripeWebhook(req as never, res1 as never);
    await stripeWebhook(req as never, res2 as never);

    // First call: processed (no duplicate flag)
    expect(res1.send).toHaveBeenCalledWith(
      expect.objectContaining({ received: true }),
    );
    expect(res1.send).not.toHaveBeenCalledWith(
      expect.objectContaining({ duplicate: true }),
    );

    // Second call: duplicate
    expect(res2.send).toHaveBeenCalledWith(
      expect.objectContaining({ duplicate: true }),
    );
  });
});

// ===========================================================================
// SECTION 3: payment_intent.succeeded
// ===========================================================================

describe("payment_intent.succeeded", () => {
  function setupForPaymentSucceeded({
    guestExists = true,
    guestData = {},
    guestGetError = undefined as Error | undefined,
    adminDocs = [] as Array<{
      id: string;
      data: () => Record<string, unknown>;
    }>,
    messagingToken = ["token_guest_1"],
  } = {}): void {
    const guestDoc = {
      exists: guestExists,
      data: () => ({
        userId: "user_1",
        firstName: "John",
        lastName: "Doe",
        balance: 1000,
        houseId: "house_1",
        ...guestData,
      }),
    };

    const userDoc = {
      exists: true,
      data: () => ({ messagingToken }),
    };

    const adminSnap = buildQuerySnap(
      adminDocs.length > 0
        ? adminDocs
        : [
            {
              id: "admin_user_1",
              data: () => ({ messagingToken: ["token_admin_1"] }),
            },
          ],
    );

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_user_1", "token_admin_1");
    const defaultUserGet = jest.fn().mockResolvedValue(userDoc);
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "webhookEvents") {
        return {
          doc: () => ({
            get: jest.fn().mockResolvedValue({ exists: false }),
            set: mockEventSet,
          }),
        };
      }
      if (name === "payments") {
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      if (name === "guests") {
        return {
          doc: jest.fn().mockReturnValue({
            get: guestGetError
              ? jest.fn().mockRejectedValue(guestGetError)
              : jest.fn().mockResolvedValue(guestDoc),
            update: mockUpdate.mockResolvedValue(undefined),
          }),
        };
      }
      if (name === "houses") {
        return {
          doc: jest.fn().mockReturnValue({ get: houseAdmin.houseDocGet }),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });
  }

  test("happy path: payment doc created, balance updated, FCM sent", async () => {
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000, // $500
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    // Payment doc written
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        stripePaymentIntentId: "pi_test_123",
        houseId: "house_1",
        guestId: "guest_1",
        // Cents — the same unit as the rentOwed decrement asserted below
        // (#82). This used to be dollars while mobile wrote cents into the
        // same field, leaving analytics unable to read either correctly.
        amount: 50000,
        currency: "usd",
        status: "succeeded",
      }),
      expect.any(Object),
    );

    // rentOwed atomically decremented by the paid amount in cents.
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ rentOwed: { __increment: -50000 } }),
    );

    // FCM sent to guest and admin
    expect(mockMessagingSend).toHaveBeenCalledTimes(2); // guest + 1 admin
  });

  test("stores payments.amount in the same unit it decrements rentOwed by (#82)", async () => {
    // The two writes come from one PaymentIntent and must not disagree about
    // units. rentOwed is unambiguously integer cents, so `amount` is too.
    // Asserting the relationship rather than a literal keeps the invariant
    // visible if the fixture amount ever changes.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 123456, // $1,234.56 — not a round number, so a /100 shows up
    });
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", pi),
    );
    setupForPaymentSucceeded();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    const paymentDoc = mockSet.mock.calls
      .map(([doc]) => doc as Record<string, unknown>)
      .find((doc) => doc.amount !== undefined);
    expect(paymentDoc).toBeDefined();

    const decrement = mockUpdate.mock.calls
      .map(([doc]) => doc as Record<string, { __increment?: number }>)
      .find((doc) => doc.rentOwed?.__increment !== undefined);
    expect(decrement).toBeDefined();

    expect(paymentDoc?.amount).toBe(123456);
    expect(paymentDoc?.amount).toBe(-decrement!.rentOwed.__increment!);
  });

  test("a concurrent in-flight delivery is asked to retry, not told the work is done", async () => {
    // Stripe times out at ~30s and re-delivers while the first attempt is still
    // running. Answering 200 here would tell Stripe the work is done while the
    // in-flight attempt may still fail — and if it then fails, nothing retries.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
    });
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", pi),
    );
    setupForPaymentSucceeded();
    mockRunTransaction.mockImplementation(
      async (fn: (txn: unknown) => Promise<unknown>) =>
        fn({
          get: jest.fn().mockResolvedValue({
            exists: true,
            get: (field: string) =>
              field === "status" ? "processing" : Date.now(),
          }),
          set: jest.fn(),
          update: jest.fn(),
        }),
    );

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  test("a transient handler failure marks the claim failed and returns 500 so Stripe retries", async () => {
    // The event is marked processed BEFORE the handler runs. If the handler then
    // throws and we still answer 200, Stripe never retries: the charge succeeded
    // at Stripe, rentOwed is never decremented, and no payment doc is written.
    // Silently, permanently. Releasing the claim lets the retry land; the
    // per-payment rentApplied transaction already makes re-delivery safe.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
    });
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", pi),
    );
    setupForPaymentSucceeded();
    mockSet.mockRejectedValueOnce(new Error("firestore unavailable"));

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    // The claim is released by status, not by deleting the doc: if this write
    // itself fails the claim merely goes stale and is reclaimed later, instead
    // of being stuck forever as it would be if release depended on a delete.
    expect(mockEventSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
      expect.objectContaining({ merge: true }),
    );
    expect(res.status).toHaveBeenCalledWith(500);
  });

  test("a deliberate refusal keeps the marker and returns 200 so Stripe stops", async () => {
    // A non-USD payment can never succeed on a USD ledger. Retrying it for three
    // days is noise, not recovery, so the claim stands and Stripe is told we are done.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
      currency: "jpy",
    });
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", pi),
    );
    setupForPaymentSucceeded();

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    // Discriminating assertion: this log line exists only on the refusal path,
    // so the test fails if the permanent/transient split is removed.
    expect(functions.logger.error).toHaveBeenCalledWith(
      "stripeWebhook: refused the event",
      expect.any(Object),
    );
    expect(mockEventSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "done" }),
      expect.objectContaining({ merge: true }),
    );
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test("refuses a non-USD payment instead of decrementing rentOwed by its raw amount", async () => {
    // rentOwed is USD cents, and Stripe amounts are the currency's smallest unit.
    // JPY is zero-decimal, so amount 50000 is about $335 but would clear $500 of
    // debt. Same fixture as the happy path above — the guest EXISTS and the
    // transaction is wired — so the decrement would fire if the guard were absent.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
      currency: "jpy",
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ rentOwed: expect.anything() }),
    );
  });

  test("records a refused non-USD payment for manual reconciliation before throwing", async () => {
    // payment_intent.succeeded fires post-capture: the funds are already taken.
    // Refusing to APPLY the payment is correct; refusing to RECORD it means the
    // operator's Stripe balance and the Regroup ledger diverge with only a log
    // line to find it by, and the event is marked done so Stripe never retries.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
      currency: "jpy",
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        stripePaymentIntentId: "pi_test_123",
        guestId: "guest_1",
        houseId: "house_1",
        currency: "jpy",
        status: "succeeded",
        amountMinorUnits: 50000,
        rentApplied: false,
        needsManualReconciliation: true,
        refusedReason: "unsupported_currency",
        // The reconciliation sweep matches on reconciledAt == null, which only
        // matches a field that exists. Dropping this hides the record.
        reconciledAt: null,
      }),
      expect.objectContaining({ merge: true }),
    );
    // `amount` means USD cents to every reader (#82). A zero-decimal currency
    // is not USD cents, so writing it under that key would credit the rent
    // ledger a figure it cannot convert. Minor units go in their own field.
    // Scoped to THIS call rather than the whole mock: after the reorder in
    // this task the success path writes an amount-bearing doc, so a
    // mock-wide negative would be asserting the absence of an unrelated call.
    const refusalCall = mockSet.mock.calls.find(
      ([doc]) => (doc as Record<string, unknown>).refusedReason !== undefined,
    );
    expect(refusalCall).toBeDefined();
    expect(refusalCall?.[0]).not.toHaveProperty("amount");
    expect(refusalCall?.[0]).toHaveProperty("createdAt");
  });

  test("a transient guest read failure returns 500 and releases the claim so Stripe retries", async () => {
    // The decrement lives in an `else` branch guarded on the snapshot. Swallowing
    // the read error skips it while the handler returns NORMALLY, so the event is
    // marked done and Stripe is told 200: the card was charged, the balance never
    // moved, and no retry can repair it. Retrying is safe — rentApplied lives on
    // paymentRef, which is in the transaction's read set.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded({ guestGetError: new Error("UNAVAILABLE") });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(mockEventSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed" }),
      expect.objectContaining({ merge: true }),
    );
  });

  test("records the payment before reading the guest, so a read failure still leaves a record", async () => {
    // The read failure returns 500 and Stripe retries, but across a
    // multi-hour degradation the resident's history and the operator's
    // dashboard would otherwise show no payment for a captured card.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded({ guestGetError: new Error("UNAVAILABLE") });

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        stripePaymentIntentId: "pi_test_123",
        status: "succeeded",
        amount: 50000,
      }),
      expect.objectContaining({ merge: true }),
    );
  });

  test("a genuinely absent guest is not retried: still 200 and marked done", async () => {
    // A read that SUCCEEDS and reports exists:false is permanent — retrying it for
    // three days accomplishes nothing. Only the transient case above may retry.
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
      amount: 50000,
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded({ guestExists: false });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockEventSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "done" }),
      expect.objectContaining({ merge: true }),
    );
  });

  test("missing guestId in metadata: handles gracefully without throwing", async () => {
    const pi = makePaymentIntent({
      metadata: { houseId: "house_1" },
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);

    mockCollection.mockImplementation((name: string) => {
      if (name === "payments")
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("missing metadata"),
      expect.any(Object),
    );
  });

  test("guest not found in Firestore: handles gracefully", async () => {
    const pi = makePaymentIntent({
      metadata: { guestId: "ghost_guest", houseId: "house_1" },
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);

    setupForPaymentSucceeded({ guestExists: false });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("guest not found"),
      expect.any(Object),
    );
    // No balance update attempted
    expect(mockUpdate).not.toHaveBeenCalled();
    // The captured payment is quarantined so the reconciliation sweep sees it.
    // reconciledAt must be an explicit null: == null never matches a missing field.
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        needsManualReconciliation: true,
        refusedReason: "guest_missing",
        reconciledAt: null,
      }),
      expect.objectContaining({ merge: true }),
    );
  });

  test("missing metadata: partial payment doc carries createdAt", async () => {
    const pi = makePaymentIntent({
      metadata: { houseId: "house_1" },
    });
    mockConstructEvent.mockReturnValue(makeStripeEvent("payment_intent.succeeded", pi));
    mockCollection.mockImplementation((name: string) => {
      if (name === "payments")
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    // analytics.ts and getPaymentHistory's orderBy("createdAt") drop docs without it.
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ guestId: null, createdAt: expect.anything() }),
      expect.objectContaining({ merge: true }),
    );
    // Cents, like every other write to this field (#82). This doc carries a
    // houseId, so analytics counts it toward the house's collected revenue —
    // in the wrong unit it would be the 100x defect by another route.
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 100000 }),
      expect.objectContaining({ merge: true }),
    );
  });


  describe("createdAt is write-once on redelivery", () => {
    const run = async (existing: { exists: boolean; data?: () => unknown }) => {
      const pi = makePaymentIntent({
        metadata: { houseId: "house_1" },
      });
      mockConstructEvent.mockReturnValue(
        makeStripeEvent("payment_intent.succeeded", pi),
      );
      mockCollection.mockImplementation((name: string) => {
        if (name === "payments")
          return {
            doc: () => ({
              set: mockSet.mockResolvedValue(undefined),
              get: jest.fn().mockResolvedValue(existing),
            }),
          };
        return {
          doc: () => ({
            set: jest.fn(),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      });
      await stripeWebhook(makeRequest({}) as never, makeResponse() as never);
    };

    test("existing createdAt is not re-stamped, updatedAt still moves", async () => {
      await run({ exists: true, data: () => ({ createdAt: "original" }) });
      const [written] = mockSet.mock.calls[0];
      expect(written).not.toHaveProperty("createdAt");
      expect(written).toHaveProperty("updatedAt");
    });

    test("existing doc without createdAt still gets one", async () => {
      await run({ exists: true, data: () => ({ status: "refunded" }) });
      expect(mockSet.mock.calls[0][0]).toHaveProperty("createdAt");
    });
  });
  test("a failed push is logged by error code and device marker, never the token", async () => {
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", makePaymentIntent({ amount: 20000 })),
    );
    setupForPaymentSucceeded();
    mockMessagingSend.mockRejectedValue(
      Object.assign(new Error("Requested entity was not found."), {
        code: "messaging/registration-token-not-registered",
      }),
    );

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    const logged = JSON.stringify([
      ...(functions.logger.info as jest.Mock).mock.calls,
      ...(functions.logger.warn as jest.Mock).mock.calls,
      ...(functions.logger.error as jest.Mock).mock.calls,
    ]);
    expect(logged).toContain("messaging/registration-token-not-registered");
    expect(logged).not.toContain("token_guest_1");
    expect(logged).not.toContain("token_admin_1");
  });

  test("FCM send fails: event still processes successfully", async () => {
    const pi = makePaymentIntent({ amount: 20000 }); // $200
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded();

    // FCM throws
    mockMessagingSend.mockRejectedValue(new Error("FCM unavailable"));

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    // Should still return 200
    expect(res.status).toHaveBeenCalledWith(200);
    // Balance was still updated before the notification attempted
    expect(mockUpdate).toHaveBeenCalled();
  });

  test("guest has no FCM tokens: no error thrown, admin still notified", async () => {
    const pi = makePaymentIntent({ amount: 10000 }); // $100
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    // Empty guest tokens — admin tokens still present via setupForPaymentSucceeded defaults
    setupForPaymentSucceeded({ messagingToken: [] });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    // Guest FCM skipped (no tokens) — no call with guest userId context
    // Admin notification should still be sent
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "token_admin_1",
        notification: expect.objectContaining({
          title: "Rent Payment Received",
        }),
      }),
    );
    // Confirm no crash occurred (logger.error not called with FCM context)
    const errorCalls = (functions.logger.error as jest.Mock).mock.calls;
    const fcmErrors = errorCalls.filter((args: unknown[]) =>
      String(args[0]).toLowerCase().includes("fcm"),
    );
    expect(fcmErrors).toHaveLength(0);
  });

  test("tap targets: the resident's receipt opens payment history, the staff push the payment dashboard", async () => {
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", makePaymentIntent({ amount: 10000 })),
    );
    setupForPaymentSucceeded();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "token_guest_1",
        data: tapData({ screen: "paymentHistory", houseId: "house_1" }),
      }),
    );
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "token_admin_1",
        data: tapData({ screen: "paymentDashboard", houseId: "house_1" }),
      }),
    );
  });

  test("rent received: both pushes carry the notifee payload, with the tap target, for the Android foreground", async () => {
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", makePaymentIntent({ amount: 10000 })),
    );
    setupForPaymentSucceeded();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    const byToken = new Map(
      mockMessagingSend.mock.calls.map((c) => [c[0].token, c[0]] as const),
    );
    const notifeeOf = (token: string) => JSON.parse(byToken.get(token).data.notifee);
    expect(notifeeOf("token_guest_1")).toEqual(
      expect.objectContaining({
        title: byToken.get("token_guest_1").notification.title,
        body: byToken.get("token_guest_1").notification.body,
        data: { screen: "paymentHistory", houseId: "house_1" },
      }),
    );
    expect(notifeeOf("token_admin_1")).toEqual(
      expect.objectContaining({
        title: "Rent Payment Received",
        data: { screen: "paymentDashboard", houseId: "house_1" },
      }),
    );
  });

  test("a redelivered payment_intent.succeeded does not decrement rentOwed twice", async () => {
    // Stripe can deliver the same event more than once, and any retry after a
    // partial failure re-enters this handler. FieldValue.increment is atomic but
    // NOT idempotent, so applying it twice would credit the resident twice and
    // the house would lose the difference. The guard is payments/{id}.rentApplied,
    // checked and set in the same transaction as the decrement.
    //
    // The handler runs two transactions in order: the event-idempotency claim,
    // then the rentOwed application. This mock answers them in sequence — the
    // event is unseen, but the payment has already had rent applied.
    let txnCall = 0;
    const installSequencedTxn = () => mockRunTransaction.mockImplementation(
      async (fn: (txn: unknown) => Promise<unknown>) => {
        txnCall += 1;
        const isPaymentTxn = txnCall === 2;
        const txn = {
          get: jest.fn().mockResolvedValue({
            exists: isPaymentTxn,
            get: (field: string) =>
              isPaymentTxn && field === "rentApplied" ? true : undefined,
          }),
          set: jest.fn(),
          update: (_ref: unknown, data: unknown) => mockUpdate(data),
        };
        return fn(txn);
      },
    );

    const pi = makePaymentIntent({ amount: 50000 });
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.succeeded", pi),
    );
    setupForPaymentSucceeded({ guestData: { rentOwed: 100000 } });
    installSequencedTxn();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    // The decrement must not have been applied a second time.
    expect(mockUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ rentOwed: expect.anything() }),
    );
  });

  test("overpayment decrements rentOwed atomically (carries a credit)", async () => {
    // $2000 paid against $1000 owed. The atomic FieldValue.increment refactor
    // intentionally removed the old zero-floor clamp — overpayment now leaves a
    // negative rentOwed (a credit). scheduledRentCollection only bills rentOwed > 0.
    const pi = makePaymentIntent({ amount: 200000 });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentSucceeded({ guestData: { rentOwed: 100000 } });

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ rentOwed: { __increment: -200000 } }),
    );
  });
});

// ===========================================================================
// SECTION 4: payment_intent.payment_failed
// ===========================================================================

describe("payment_intent.payment_failed", () => {
  function setupForPaymentFailed(): void {
    // The failure is recorded inside a transaction, so it can't overwrite a paid
    // payment. Delegate to the doc-level mock, so assertions keep checking the write.
    mockRunTransaction.mockImplementation(
      async (fn: (txn: unknown) => Promise<unknown>) =>
        fn({
          get: jest.fn().mockResolvedValue({
            exists: false,
            get: (_field: string) => undefined,
          }),
          set: (_ref: unknown, data: unknown, options: unknown) =>
            mockSet(data, options),
          update: (_ref: unknown, data: unknown) => mockUpdate(data),
        }),
    );

    const guestDoc = {
      exists: true,
      data: () => ({
        userId: "user_1",
        firstName: "Jane",
        lastName: "Smith",
        balance: 500,
        houseId: "house_1",
      }),
    };

    const userDoc = {
      exists: true,
      data: () => ({ messagingToken: ["token_guest_1"] }),
    };

    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    mockCollection.mockImplementation((name: string) => {
      if (name === "payments")
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      if (name === "guests") {
        return {
          doc: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(guestDoc) }),
        };
      }
      if (name === "users") {
        return {
          doc: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(userDoc) }),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });
  }

  function makeFailedPaymentIntent(
    code: string,
    extraProps: Partial<Stripe.PaymentIntent> = {},
  ): Stripe.PaymentIntent {
    return makePaymentIntent({
      status: "requires_payment_method",
      last_payment_error: {
        code,
        message: `Error: ${code}`,
        decline_code:
          code === "card_declined" ? "insufficient_funds" : undefined,
        type: "card_error",
      } as Stripe.PaymentIntent["last_payment_error"],
      ...extraProps,
    });
  }

  test("tap target: the resident's failure push opens the payment screen to retry", async () => {
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.payment_failed", makeFailedPaymentIntent("card_declined")),
    );
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "token_guest_1",
        notification: expect.objectContaining({ title: "Payment Failed" }),
        data: tapData({ screen: "residentPayment", houseId: "house_1" }),
      }),
    );
  });

  test("the resident's failure push carries the notifee payload the Android foreground shows, with its tap target", async () => {
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.payment_failed", makeFailedPaymentIntent("card_declined")),
    );
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    const sent = mockMessagingSend.mock.calls
      .map((c) => c[0])
      .find((m) => m.token === "token_guest_1");
    expect(sent.android).toEqual({ notification: { channelId: "default-channel-id" } });
    const notifee = JSON.parse(sent.data.notifee);
    expect(notifee).toEqual(
      expect.objectContaining({
        title: "Payment Failed",
        body: sent.notification.body,
        data: { screen: "residentPayment", houseId: "house_1" },
        android: { channelId: "default-channel-id", pressAction: { id: "default" } },
      }),
    );
  });

  test("records the failed payment amount in cents (#82)", async () => {
    // A failed payment is excluded from the analytics window by status, but
    // the resident's history reads the same `amount` field as every other
    // payment doc, so the unit still has to agree.
    const pi = makeFailedPaymentIntent("card_declined", { amount: 123456 });
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.payment_failed", pi),
    );
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 123456, status: "failed" }),
      expect.objectContaining({ merge: true }),
    );
  });

  test("failed payment doc carries createdAt so it appears in history", async () => {
    // getPaymentHistory orders by createdAt, and Firestore drops documents that
    // lack the ordered field. A failed PaymentIntent with no earlier doc would
    // otherwise never show in the resident's history.
    const pi = makeFailedPaymentIntent("card_declined");
    mockConstructEvent.mockReturnValue(
      makeStripeEvent("payment_intent.payment_failed", pi),
    );
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "failed", createdAt: expect.anything() }),
      expect.objectContaining({ merge: true }),
    );
  });

  test("card_declined: failure message includes decline reason", async () => {
    const pi = makeFailedPaymentIntent("card_declined");
    const event = makeStripeEvent("payment_intent.payment_failed", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          body: expect.stringContaining("insufficient_funds"),
        }),
      }),
    );
  });

  test("insufficient_funds: message suggests ACH", async () => {
    const pi = makeFailedPaymentIntent("insufficient_funds");
    const event = makeStripeEvent("payment_intent.payment_failed", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          body: expect.stringContaining("ACH"),
        }),
      }),
    );
  });

  test("authentication_required: correct re-authenticate message", async () => {
    const pi = makeFailedPaymentIntent("authentication_required");
    const event = makeStripeEvent("payment_intent.payment_failed", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          body: expect.stringContaining("re-authenticate"),
        }),
      }),
    );
  });

  test("unknown failure code: handled gracefully with generic message", async () => {
    const pi = makeFailedPaymentIntent("do_not_honor");
    const event = makeStripeEvent("payment_intent.payment_failed", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentFailed();

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockMessagingSend).toHaveBeenCalled();
  });

  test("payment doc updated with failure details", async () => {
    const pi = makeFailedPaymentIntent("card_declined");
    const event = makeStripeEvent("payment_intent.payment_failed", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "failed",
        failureCode: "card_declined",
      }),
      expect.any(Object),
    );
  });

  test("failure logged for ops visibility", async () => {
    const pi = makeFailedPaymentIntent("card_declined");
    const event = makeStripeEvent("payment_intent.payment_failed", pi);
    mockConstructEvent.mockReturnValue(event);
    setupForPaymentFailed();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(functions.logger.error).toHaveBeenCalledWith(
      "payment_intent.payment_failed",
      expect.objectContaining({ failureCode: "card_declined" }),
    );
  });
});

// ===========================================================================
// SECTION 5: charge.dispute.created
// ===========================================================================

describe("charge.dispute.created", () => {
  test("happy path: payment doc marked disputed, admin notified", async () => {
    const dispute = makeDispute({ status: "needs_response" });
    const event = makeStripeEvent("charge.dispute.created", dispute);
    mockConstructEvent.mockReturnValue(event);

    mockChargesRetrieve.mockResolvedValue({
      id: "ch_test_123",
      payment_intent: "pi_test_123",
      metadata: { houseId: "house_1" },
    });

    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_1", "token_admin_1");
    const defaultUserGet = jest
      .fn()
      .mockResolvedValue({ exists: false, data: () => ({}) });
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "payments") {
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      if (name === "houses") {
        return {
          doc: jest.fn().mockReturnValue({ get: houseAdmin.houseDocGet }),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    // The disputed mark is written in the dispute record's transaction.
    mockRunTransaction.mockImplementation(async (fn: (txn: unknown) => Promise<unknown>) =>
      fn({
        get: jest.fn().mockResolvedValue({
          exists: false,
          get: () => undefined,
          data: () => undefined,
        }),
        set: (_ref: unknown, data: unknown, opts: unknown) => mockSet(data, opts),
        update: jest.fn(),
      }),
    );

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    // Payment marked as disputed
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({ disputed: true }),
      expect.any(Object),
    );

    // Admin notified
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Rent payment disputed",
        }),
        data: expect.objectContaining({ screen: "paymentDashboard" }),
      }),
    );
  });

  // A transient Stripe error used to be swallowed, losing the disputed mark
  // and the notice for good; now the event is released and Stripe retries it.
  test("charge retrieve fails: the event is released for retry", async () => {
    const dispute = makeDispute();
    const event = makeStripeEvent("charge.dispute.created", dispute);
    mockConstructEvent.mockReturnValue(event);

    mockChargesRetrieve.mockRejectedValue(new Error("Stripe API error"));

    mockCollection.mockImplementation(() => ({
      doc: () => ({
        set: jest.fn(),
        get: jest.fn().mockResolvedValue({ exists: false }),
      }),
      where: jest.fn().mockReturnThis(),
      get: jest.fn().mockResolvedValue(buildQuerySnap([])),
    }));

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ===========================================================================
// SECTION 6: invoice.payment_succeeded
// ===========================================================================

describe("invoice.payment_succeeded", () => {
  test("happy path: subscription status → active, currentPeriodEnd updated", async () => {
    const invoice = makeInvoice();
    const event = makeStripeEvent("invoice.payment_succeeded", invoice);
    mockConstructEvent.mockReturnValue(event);

    const subRef = {
      update: mockUpdate.mockResolvedValue(undefined),
      set: mockSet.mockResolvedValue(undefined),
    };
    const subSnap = buildQuerySnap([
      {
        id: "sub_doc_1",
        data: () => ({
          houseId: "house_1",
          stripeSubscriptionId: "sub_test_123",
          status: "past_due",
        }),
        ref: subRef,
      },
    ]);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(subSnap) }),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "active" }),
    );
  });

  test("invoice with no subscription parent: logs warning, returns 200", async () => {
    const invoice = makeInvoice({ parent: null });
    const event = makeStripeEvent("invoice.payment_succeeded", invoice);
    mockConstructEvent.mockReturnValue(event);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue(buildQuerySnap([])),
          }),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("no subscription on invoice"),
      expect.any(Object),
    );
  });

  test("subscription not found: logs warning, returns 200", async () => {
    const invoice = makeInvoice();
    const event = makeStripeEvent("invoice.payment_succeeded", invoice);
    mockConstructEvent.mockReturnValue(event);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue(buildQuerySnap([])),
          }),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining("subscription not found"),
      expect.any(Object),
    );
  });
});

// ===========================================================================
// SECTION 7: invoice.payment_failed
// ===========================================================================

describe("invoice.payment_failed", () => {
  // Stripe's current state of the subscription: past due after a failure.
  beforeEach(() => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_test_123",
      status: "past_due",
      metadata: {},
      items: { data: [] },
    });
  });

  function setupSubLookup(houseId = "house_1", status = "active"): void {
    const subRef = {
      update: mockUpdate.mockResolvedValue(undefined),
      set: mockSet.mockResolvedValue(undefined),
    };
    const subSnap = buildQuerySnap([
      {
        id: "sub_doc_1",
        data: () => ({
          houseId,
          stripeSubscriptionId: "sub_test_123",
          status,
          userId: "admin_1",
        }),
        ref: subRef,
      },
    ]);

    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_1", "token_admin_1");
    const defaultUserGet = jest
      .fn()
      .mockResolvedValue({ exists: false, data: () => ({}) });
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(subSnap) }),
        };
      }
      if (name === "houses") {
        return {
          doc: jest.fn().mockReturnValue({ get: houseAdmin.houseDocGet }),
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });
  }

  test("a failure Stripe reports past due: status → past_due", async () => {
    const invoice = makeInvoice({ attempt_count: 1 });
    const event = makeStripeEvent("invoice.payment_failed", invoice);
    mockConstructEvent.mockReturnValue(event);
    setupSubLookup();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "past_due" }),
    );
  });

  test("a failure Stripe reports unpaid: status → unpaid", async () => {
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_test_123",
      status: "unpaid",
      metadata: {},
      items: { data: [] },
    });
    const invoice = makeInvoice({ attempt_count: 3 });
    const event = makeStripeEvent("invoice.payment_failed", invoice);
    mockConstructEvent.mockReturnValue(event);
    setupSubLookup();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "unpaid" }),
    );
  });

  test("missing next_payment_attempt: handled gracefully", async () => {
    const invoice = makeInvoice({
      attempt_count: 1,
      next_payment_attempt: null,
    });
    const event = makeStripeEvent("invoice.payment_failed", invoice);
    mockConstructEvent.mockReturnValue(event);
    setupSubLookup();

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    // Notification sent without retry date — body should not contain 'retry'
    const calls = mockMessagingSend.mock.calls;
    const bodyStrings = calls.map(
      (c: [{ notification: { body: string } }]) => c[0].notification.body,
    );
    expect(bodyStrings.some((b: string) => b.includes("Next retry"))).toBe(
      false,
    );
  });

  test("next_payment_attempt present: retry date included in notification", async () => {
    const futureTimestamp = Math.floor(Date.now() / 1000) + 86400; // 1 day from now
    const invoice = makeInvoice({
      attempt_count: 1,
      next_payment_attempt: futureTimestamp,
    });
    const event = makeStripeEvent("invoice.payment_failed", invoice);
    mockConstructEvent.mockReturnValue(event);
    setupSubLookup();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          body: expect.stringContaining("Next retry"),
        }),
      }),
    );
  });

  test("operator notification sent on payment failure", async () => {
    const invoice = makeInvoice({ attempt_count: 2 });
    const event = makeStripeEvent("invoice.payment_failed", invoice);
    mockConstructEvent.mockReturnValue(event);
    setupSubLookup();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Subscription Payment Failed",
        }),
      }),
    );
  });

  test("tap target: the operator's payment-failure push opens web billing, naming no house", async () => {
    const invoice = makeInvoice({ attempt_count: 2 });
    mockConstructEvent.mockReturnValue(makeStripeEvent("invoice.payment_failed", invoice));
    setupSubLookup();

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({ title: "Subscription Payment Failed" }),
        data: tapData({ screen: "webBilling" }),
      }),
    );
  });
});

// ===========================================================================
// SECTION 8: customer.subscription.deleted
// ===========================================================================

describe("customer.subscription.deleted", () => {
  test("status updated to canceled, operator notified", async () => {
    const sub = makeSubscription({
      status: "active",
      canceled_at: Math.floor(Date.now() / 1000),
      metadata: { guestCount: "5", userId: "admin_1" },
    });
    const event = makeStripeEvent("customer.subscription.deleted", sub);
    mockConstructEvent.mockReturnValue(event);

    const subRef = {
      update: mockUpdate.mockResolvedValue(undefined),
      set: mockSet.mockResolvedValue(undefined),
    };
    const subSnap = buildQuerySnap([
      {
        id: "sub_doc_1",
        data: () => ({
          houseId: "house_1",
          stripeSubscriptionId: "sub_test_123",
        }),
        ref: subRef,
      },
    ]);
    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_1", "token_admin_1");
    const defaultUserGet = jest
      .fn()
      .mockResolvedValue({ exists: false, data: () => ({}) });
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(subSnap) }),
        };
      }
      if (name === "houses") {
        return {
          doc: jest.fn().mockReturnValue({ get: houseAdmin.houseDocGet }),
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "canceled" }),
    );
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Subscription Canceled",
        }),
      }),
    );
    // Tap target: the operator's billing page on the web, no house.
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({ title: "Subscription Canceled" }),
        data: tapData({ screen: "webBilling" }),
      }),
    );
  });

  test("subscription not found: logs warning, returns 200", async () => {
    const sub = makeSubscription();
    const event = makeStripeEvent("customer.subscription.deleted", sub);
    mockConstructEvent.mockReturnValue(event);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue(buildQuerySnap([])),
          }),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.warn).toHaveBeenCalled();
  });
});

// ===========================================================================
// SECTION 9: customer.subscription.updated
// ===========================================================================

describe("customer.subscription.updated", () => {
  function setupForSubUpdated(previousStatus: string): void {
    const subRef = {
      update: mockUpdate.mockResolvedValue(undefined),
      set: mockSet.mockResolvedValue(undefined),
    };
    const subSnap = buildQuerySnap([
      {
        id: "sub_doc_1",
        data: () => ({
          houseId: "house_1",
          stripeSubscriptionId: "sub_test_123",
          status: previousStatus,
          planId: "price_old",
          guestCount: 3,
        }),
        ref: subRef,
      },
    ]);
    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_1", "token_admin_1");
    const defaultUserGet = jest
      .fn()
      .mockResolvedValue({ exists: false, data: () => ({}) });
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "subscriptions") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(subSnap) }),
        };
      }
      if (name === "houses") {
        return {
          doc: jest.fn().mockReturnValue({ get: houseAdmin.houseDocGet }),
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });
  }

  test("updates plan info, guest count, and billing cycle", async () => {
    const sub = makeSubscription({
      status: "active",
      items: {
        data: [{ price: { id: "price_new" } }],
      } as Stripe.ApiList<Stripe.SubscriptionItem>,
      metadata: { guestCount: "10" },
    });
    const event = makeStripeEvent("customer.subscription.updated", sub);
    mockConstructEvent.mockReturnValue(event);
    setupForSubUpdated("active");

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        planId: "price_new",
        guestCount: 10,
        status: "active",
      }),
    );
  });

  test("status changed to past_due: operator notified", async () => {
    const sub = makeSubscription({
      status: "past_due" as Stripe.Subscription["status"],
      metadata: { guestCount: "5", userId: "admin_1" },
    });
    const event = makeStripeEvent("customer.subscription.updated", sub);
    mockConstructEvent.mockReturnValue(event);
    setupForSubUpdated("active"); // was active before

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Subscription Past Due",
        }),
      }),
    );
  });

  test("tap target: the operator's past-due push opens web billing, naming no house", async () => {
    const sub = makeSubscription({
      status: "past_due" as Stripe.Subscription["status"],
      metadata: { guestCount: "5", userId: "admin_1" },
    });
    mockConstructEvent.mockReturnValue(makeStripeEvent("customer.subscription.updated", sub));
    setupForSubUpdated("active");

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({ title: "Subscription Past Due" }),
        data: tapData({ screen: "webBilling" }),
      }),
    );
  });

  test("status already past_due: admin NOT notified again", async () => {
    const sub = makeSubscription({
      status: "past_due" as Stripe.Subscription["status"],
    });
    const event = makeStripeEvent("customer.subscription.updated", sub);
    mockConstructEvent.mockReturnValue(event);
    setupForSubUpdated("past_due"); // was already past_due

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// SECTION 10: account.updated
// ===========================================================================

describe("account.updated", () => {
  function setupForAccountUpdated(
    houseExists: boolean,
    previousStatus: HouseStatus = "active",
    stripeAccountApi: "v1" | "v2" = "v2",
  ): void {
    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    const houseSnap = houseExists
      ? buildQuerySnap([
          {
            id: "house_1",
            data: () => ({
              stripeAccountId: "acct_test_123",
              stripeAccountApi,
              stripeStatus: previousStatus,
              stripeChargesEnabled: true,
              stripePayoutsEnabled: true,
            }),
          },
        ])
      : buildQuerySnap([]);

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_1", "token_admin_1");
    const defaultUserGet = jest
      .fn()
      .mockResolvedValue({ exists: false, data: () => ({}) });
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "houses") {
        // doc(houseId) is used by both the existing account.update flow (.update)
        // and the new sendFcmToHouseAdmins flow (.get returning the house).
        const houseDoc = {
          update: mockUpdate.mockResolvedValue(undefined),
          get: houseAdmin.houseDocGet,
        };
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(houseSnap) }),
          doc: jest.fn().mockReturnValue(houseDoc),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });
  }

  test("active transfers capability → status active", async () => {
    // charges_enabled is false on the payload, as it is on every healthy
    // recipient account. The authoritative read is what decides.
    const account = makeAccount({
      charges_enabled: false,
      payouts_enabled: false,
    });
    const event = makeStripeEvent("account.updated", account);
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue(makeV2RecipientAccount("active"));
    setupForAccountUpdated(true, "pending");

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockV2AccountsRetrieve).toHaveBeenCalledWith("acct_test_123", {
      include: ["configuration.recipient", "requirements"],
    });
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "active",
        stripeChargesEnabled: true,
        stripePayoutsEnabled: true,
      }),
    );
  });

  test("re-reads authoritative state rather than trusting the event payload", async () => {
    // A payload that would have mapped to `active` under the old v1 reading,
    // against a live account that is actually restricted.
    const account = makeAccount({
      charges_enabled: true,
      payouts_enabled: true,
    });
    const event = makeStripeEvent("account.updated", account);
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue(
      makeV2RecipientAccount("restricted", [
        { description: "Government-issued ID", deadline: "past_due" },
      ]),
    );
    setupForAccountUpdated(true, "active");

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "restricted",
        stripeChargesEnabled: false,
        stripePayoutsEnabled: false,
        stripeRequirements: ["Government-issued ID"],
      }),
    );
  });

  test("restricted transfers capability → status restricted", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue(
      makeV2RecipientAccount("restricted", [
        { description: "Identity document", deadline: "currently_due" },
      ]),
    );
    setupForAccountUpdated(true, "active");

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ stripeStatus: "restricted" }),
    );
  });

  test("pending transfers capability → status pending", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue(makeV2RecipientAccount("pending"));
    setupForAccountUpdated(true, "pending");

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ stripeStatus: "pending" }),
    );
  });

  test("account went active → restricted: admin notified", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue(
      makeV2RecipientAccount("restricted", [
        { description: "Identity document", deadline: "past_due" },
      ]),
    );
    setupForAccountUpdated(true, "active"); // previously active

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Stripe Account Restricted",
        }),
        data: expect.objectContaining({ screen: "stripeSettings" }),
      }),
    );
  });

  test("account stays restricted: no double notification on same state", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue(
      makeV2RecipientAccount("restricted", [
        { description: "Identity document", deadline: "currently_due" },
      ]),
    );
    setupForAccountUpdated(true, "restricted"); // was already restricted

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    // Should update Firestore but NOT send notification (not a transition)
    expect(mockUpdate).toHaveBeenCalled();
    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  test("account ID not found in any house: no crash, and Stripe is not called", async () => {
    const account = makeAccount({ id: "acct_unknown" });
    const event = makeStripeEvent("account.updated", account);
    mockConstructEvent.mockReturnValue(event);
    setupForAccountUpdated(false); // no house found

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockV2AccountsRetrieve).not.toHaveBeenCalled();
  });

  test("a gone account is marked disconnected rather than left stale", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    const missing = Object.assign(
      new Error("No such account: acct_test_123"),
      { type: "StripeInvalidRequestError", code: "resource_missing" },
    );
    mockV2AccountsRetrieve.mockRejectedValue(missing);
    setupForAccountUpdated(true, "active");

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ stripeStatus: "disconnected" }),
    );
  });

  test("a closed account is marked disconnected even though it still retrieves", async () => {
    // Closed v2 accounts are returned with closed: true, not resource_missing,
    // and keep their last capability status. Trusting that status would leave
    // the house active against an account Stripe accepts no transfers for.
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockResolvedValue({
      ...makeV2RecipientAccount("active"),
      closed: true,
    });
    setupForAccountUpdated(true, "active");

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "disconnected",
        stripeChargesEnabled: false,
        stripePayoutsEnabled: false,
      }),
    );
  });

  test("a v1 house is re-read through the v1 accounts resource, gated on transfers", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockRejectedValue(
      new Error("v2 must not be used for a v1 house"),
    );
    mockV1AccountsRetrieve.mockResolvedValue({
      id: "acct_test_123",
      object: "account",
      charges_enabled: false,
      payouts_enabled: true,
      capabilities: { card_payments: "active", transfers: "active" },
      requirements: { currently_due: [], past_due: [], eventually_due: [], disabled_reason: null },
    });
    setupForAccountUpdated(true, "pending", "v1");

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockV1AccountsRetrieve).toHaveBeenCalledWith("acct_test_123");
    expect(mockV2AccountsRetrieve).not.toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "active",
        stripeChargesEnabled: false,
        stripePayoutsEnabled: true,
      }),
    );
  });

  test("a v1 house Stripe has disabled is marked restricted", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV1AccountsRetrieve.mockResolvedValue({
      id: "acct_test_123",
      object: "account",
      charges_enabled: false,
      payouts_enabled: false,
      capabilities: { card_payments: "inactive", transfers: "inactive" },
      requirements: {
        currently_due: [],
        past_due: ["external_account"],
        eventually_due: [],
        disabled_reason: "requirements.past_due",
      },
    });
    setupForAccountUpdated(true, "active", "v1");

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ stripeStatus: "restricted" }),
    );
  });

  test("an unreadable v1 account stops retrying but leaves the house as it was", async () => {
    // A deleted v1 account and a key that cannot see it both return 403
    // account_invalid, so it is not proof the account is gone — a wrong-key
    // deploy must not disconnect every house. But it never resolves on retry,
    // so the event is acknowledged with an error log instead of being
    // re-delivered for three days.
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV1AccountsRetrieve.mockRejectedValue(
      Object.assign(new Error("does not have access to account"), {
        type: "StripePermissionError",
        code: "account_invalid",
      }),
    );
    setupForAccountUpdated(true, "active", "v1");

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("account_invalid"),
      expect.objectContaining({ houseId: "house_1", accountId: "acct_test_123" }),
    );
  });

  test("a transient retrieve failure is retried, not recorded as disconnected", async () => {
    const event = makeStripeEvent("account.updated", makeAccount());
    mockConstructEvent.mockReturnValue(event);
    mockV2AccountsRetrieve.mockRejectedValue(
      Object.assign(new Error("Too many requests"), {
        type: "StripeRateLimitError",
      }),
    );
    setupForAccountUpdated(true, "active");

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(mockUpdate).not.toHaveBeenCalledWith(
      expect.objectContaining({ stripeStatus: "disconnected" }),
    );
  });
});

// ===========================================================================
// SECTION 11: payout.failed
// ===========================================================================

describe("payout.failed", () => {
  function setupForPayoutFailed(houseFound: boolean): void {
    const adminSnap = buildQuerySnap([
      { id: "admin_1", data: () => ({ messagingToken: ["token_admin_1"] }) },
    ]);

    const houseSnap = houseFound
      ? buildQuerySnap([
          {
            id: "house_1",
            data: () => ({
              stripeAccountId: "acct_test_123",
              stripeStatus: "active",
            }),
          },
        ])
      : buildQuerySnap([]);

    // sendFcmToHouseAdmins reads houses/{id}, the staff uids (house-roles), then users/{uid} → messagingToken.
    const houseAdmin = buildHouseAdminMock("admin_1", "token_admin_1");
    const defaultUserGet = jest
      .fn()
      .mockResolvedValue({ exists: false, data: () => ({}) });
    const userDocFactory = houseAdmin.buildUserDocGet(defaultUserGet);

    mockCollection.mockImplementation((name: string) => {
      if (name === "houses") {
        return {
          where: jest.fn().mockReturnThis(),
          limit: jest
            .fn()
            .mockReturnValue({ get: jest.fn().mockResolvedValue(houseSnap) }),
          doc: jest.fn().mockReturnValue({ get: houseAdmin.houseDocGet }),
        };
      }
      if (name === "users") {
        return {
          doc: jest.fn((uid: string) => userDocFactory(uid)),
          where: jest.fn().mockReturnThis(),
          get: jest.fn().mockResolvedValue(adminSnap),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });
  }

  test("house found by account ID: admin notified with payout details", async () => {
    const payout = makePayout({ amount: 150000 }); // $1500
    const event = makeStripeEvent("payout.failed", payout, {
      account: "acct_test_123",
    });
    mockConstructEvent.mockReturnValue(event);
    setupForPayoutFailed(true);

    await stripeWebhook(makeRequest({}) as never, makeResponse() as never);

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Payout Failed",
          body: expect.stringContaining("$1500.00"),
        }),
        data: expect.objectContaining({ screen: "stripeSettings" }),
      }),
    );
  });

  test("no account on event: logs warning, returns 200", async () => {
    const payout = makePayout();
    const event = makeStripeEvent("payout.failed", payout); // no account field
    mockConstructEvent.mockReturnValue(event);
    setupForPayoutFailed(false);

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.warn).toHaveBeenCalled();
  });

  // Stripe sends a connected account's payout.failed only to endpoints that
  // listen to connected accounts, so this is the delivery that matters.
  test("Connect endpoint: a connected account's failed payout notifies the house admins", async () => {
    const payout = makePayout({ amount: 150000 }); // $1500
    const event = makeStripeEvent("payout.failed", payout, {
      account: "acct_test_123",
    });
    mockConstructEvent.mockReturnValue(event);
    setupForPayoutFailed(true);

    const res = makeResponse();
    await handleStripeConnectWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        notification: expect.objectContaining({
          title: "Payout Failed",
          body: expect.stringContaining("$1500.00"),
        }),
      }),
    );
  });

  // A failed house lookup must not read as "no house": the event would be
  // marked done and the only alert lost. It answers 500 so Stripe retries.
  test("Connect endpoint: a house lookup error releases the event for retry", async () => {
    const event = makeStripeEvent("payout.failed", makePayout(), {
      account: "acct_test_123",
    });
    mockConstructEvent.mockReturnValue(event);
    setupForPayoutFailed(true);
    const base = mockCollection.getMockImplementation() as (n: string) => unknown;
    mockCollection.mockImplementation((name: string) =>
      name === "houses"
        ? {
            where: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockRejectedValue(new Error("unavailable")),
            }),
          }
        : base(name),
    );

    const res = makeResponse();
    await handleStripeConnectWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  test("unknown destination (house not found): no crash", async () => {
    const payout = makePayout({ destination: "ba_unknown" });
    const event = makeStripeEvent("payout.failed", payout, {
      account: "acct_unknown",
    });
    mockConstructEvent.mockReturnValue(event);
    setupForPayoutFailed(false); // house not found

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockMessagingSend).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// SECTION 12: General error handling
// ===========================================================================

describe("General error handling", () => {
  test("Firestore write fails: returns 500 so Stripe retries", async () => {
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);

    // Firestore throws for every operation
    mockCollection.mockImplementation(() => ({
      doc: () => ({
        set: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
        get: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
        update: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
      }),
      where: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnValue({
        get: jest.fn().mockRejectedValue(new Error("Firestore unavailable")),
      }),
    }));

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    // Expectation deliberately flipped. This previously asserted 200 "to prevent
    // Stripe retry storms", which made a transient Firestore outage lose the
    // payment permanently: the event was already marked processed, so Stripe
    // never retried and rentOwed was never decremented. A transient failure is
    // exactly what retries exist for. Storms are prevented by refusing
    // unfixable events with PermanentWebhookError, which still answers 200.
    expect(res.status).toHaveBeenCalledWith(500);
  });

  test("unrecognized event type: ignored, returns 200", async () => {
    const event = makeStripeEvent("product.created", { id: "prod_123" });
    mockConstructEvent.mockReturnValue(event);

    mockCollection.mockImplementation(() => ({
      doc: () => ({
        set: jest.fn(),
        get: jest.fn().mockResolvedValue({ exists: false }),
      }),
    }));

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(functions.logger.info).toHaveBeenCalledWith(
      expect.stringContaining("unhandled event type"),
      expect.any(Object),
    );
  });

  test("event handler throws: the claim is released and 500 is returned", async () => {
    const pi = makePaymentIntent();
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);

    // Make idempotency pass, then throw in collection access
    let collectionCallCount = 0;
    mockCollection.mockImplementation(() => {
      collectionCallCount++;
      if (collectionCallCount > 1) {
        throw new Error("Simulated fatal handler error");
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(functions.logger.error).toHaveBeenCalledWith(
      "stripeWebhook: event handler threw, released for retry",
      expect.any(Object),
    );
  });

  test("idempotency check failure: processing continues (fail open)", async () => {
    const pi = makePaymentIntent({
      metadata: { guestId: "guest_1", houseId: "house_1" },
    });
    const event = makeStripeEvent("payment_intent.succeeded", pi);
    mockConstructEvent.mockReturnValue(event);

    // Transaction throws — idempotency check fails
    mockRunTransaction.mockRejectedValue(new Error("Transaction contention"));

    mockCollection.mockImplementation((name: string) => {
      if (name === "payments")
        return {
          doc: () => ({
            set: mockSet.mockResolvedValue(undefined),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      if (name === "guests") {
        return {
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      return {
        doc: () => ({
          set: jest.fn(),
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const res = makeResponse();
    await stripeWebhook(makeRequest({}) as never, res as never);

    expect(res.status).toHaveBeenCalledWith(200);
    // Error logged
    expect(functions.logger.error).toHaveBeenCalledWith(
      "stripeWebhook: idempotency check failed",
      expect.any(Object),
    );
  });
});
