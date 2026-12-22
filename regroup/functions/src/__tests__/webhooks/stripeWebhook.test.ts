/**
 * Unit tests for src/webhooks/stripeWebhook.ts
 *
 * Mock strategy:
 *   - stripe: the webhook source instantiates `new Stripe(...)` inline per-request,
 *     so we mock the 'stripe' package constructor directly.
 *   - firebase-admin: mocked with a lightweight in-memory Firestore.
 *   - firebase-functions/v2/https: onRequest is unwrapped to return the handler.
 *   - firebase-functions/params: defineSecret is a no-op stub.
 *   - firebase-functions: logger is silenced.
 */

// ---------------------------------------------------------------------------
// Firestore mock state — declared with mock* prefix so Jest hoisting permits
// them inside jest.mock factory functions.
// ---------------------------------------------------------------------------
const mockRunTransaction = jest.fn();
const mockCollectionStore: Record<string, Record<string, any>> = {};

function mockGetDoc(collection: string, id: string) {
  const data = (mockCollectionStore[collection] ?? {})[id];
  return { exists: !!data, data: () => data ?? {}, id };
}

function mockBuildQuerySnap(
  docs: Array<{ id: string; data: Record<string, any> }>,
) {
  return {
    empty: docs.length === 0,
    docs: docs.map((d) => ({
      id: d.id,
      exists: true,
      data: () => d.data,
      ref: {
        update: jest.fn().mockResolvedValue(undefined),
        set: jest.fn().mockResolvedValue(undefined),
      },
    })),
  };
}

// Mutable query results for .where() chains — tests set these before running.
let mockWhereResults: Array<{ id: string; data: Record<string, any> }> = [];

const mockDocGet = jest.fn();
const mockDocUpdate = jest.fn().mockResolvedValue(undefined);
const mockDocSet = jest.fn().mockResolvedValue(undefined);
const mockCollectionFn = jest.fn();
const mockMessagingSend = jest.fn().mockResolvedValue("message-id");

// Batch write mocks — needed by updateHouseSubscriptionStatus (B10/B8)
const mockBatchUpdate = jest.fn();
const mockBatchCommit = jest.fn().mockResolvedValue(undefined);
const mockBatch = jest.fn(() => ({
  update: mockBatchUpdate,
  commit: mockBatchCommit,
}));

// Stripe subscriptions.retrieve mock — needed by handleInvoicePaymentSucceeded
const mockSubscriptionsRetrieve = jest.fn();
// The failure handler re-reads the invoice: open unless a test says otherwise.
const mockInvoicesRetrieve = jest.fn();

// ---------------------------------------------------------------------------
// firebase-admin mock
// ---------------------------------------------------------------------------
// The refund restore has its own suite (refundRestore.test.ts); here we only
// check the handler calls it with the cumulative refunded amount (#198).
const mockRestoreRefundedRent = jest.fn((..._args: any[]) => Promise.resolve(0));
jest.mock("../../webhooks/refundRestore", () => ({
  rentDecrementCents: jest.requireActual("../../webhooks/refundRestore").rentDecrementCents,
  rentAppliedFields: jest.requireActual("../../webhooks/refundRestore").rentAppliedFields,
  restoreRefundedRent: (...args: any[]) => mockRestoreRefundedRent(...args),
}));

// The dispute record and the lost-dispute rent restore have their own suites
// (paymentDisputeRecord, disputeRentRestore); here only the routing is checked.
const mockRecordDisputeStage = jest.fn((..._args: any[]) => Promise.resolve("due"));
jest.mock("../../webhooks/paymentDisputeRecord", () => ({
  recordDisputeStage: (...args: any[]) => mockRecordDisputeStage(...args),
  markNoticeSent: () => Promise.resolve(),
  releaseNoticeClaim: () => Promise.resolve(),
  storedDisputeStatus: () => Promise.resolve(null),
  CLOSED_STATUSES: new Set(["won", "lost", "warning_closed", "prevented"]),
}));
const mockRestoreDisputedRent = jest.fn((..._args: any[]) => Promise.resolve(0));
jest.mock("../../webhooks/disputeRentRestore", () => ({
  restoreDisputedRent: (...args: any[]) => mockRestoreDisputedRent(...args),
  undoDisputedRent: () => Promise.resolve(0),
  rentRestoredFor: () => Promise.resolve(0),
}));

jest.mock("firebase-admin", () => {
  const firestoreFn = jest.fn(() => ({
    collection: mockCollectionFn,
    runTransaction: mockRunTransaction,
    batch: mockBatch,
  }));
  // Static FieldValue used by updateHouseSubscriptionStatus (e.g. FieldValue.delete())
  (firestoreFn as any).FieldValue = {
    delete: jest.fn(() => "__FieldValue.delete__"),
    serverTimestamp: jest.fn(() => "__FieldValue.serverTimestamp__"),
    increment: jest.fn((n: number) => ({ __increment: n })),
  };
  return {
    initializeApp: jest.fn(),
    app: jest.fn(() => ({})),
    firestore: firestoreFn,
    messaging: jest.fn(() => ({ send: mockMessagingSend })),
  };
});

// ---------------------------------------------------------------------------
// firebase-functions/v2/https mock — unwrap onRequest to return the handler
// ---------------------------------------------------------------------------
// The options object is RECORDED so the `secrets:` arrays can be asserted.
// Discarding it lets a deleted binding pass every test here while collapsing the
// candidate list to one secret in production.
//
// Stored on globalThis because a jest.mock factory is hoisted above module-scope
// consts, and because onRequest is called at import time: anything recorded on
// the jest.fn itself is wiped by the jest.clearAllMocks() in beforeEach.
jest.mock("firebase-functions/v2/https", () => {
  const actual = jest.requireActual("firebase-functions/v2/https");
  return {
    ...actual,
    onRequest: jest.fn((_optsOrHandler: any, handler?: any) => {
      if (typeof _optsOrHandler === "function") {
        return _optsOrHandler;
      }
      const g = globalThis as any;
      (g.__onRequestOptions ??= []).push(_optsOrHandler);
      return handler;
    }),
  };
});

/** Every options object onRequest was constructed with, in declaration order. */
const recordedOnRequestOptions = (): Array<{ secrets?: unknown[] }> =>
  ((globalThis as any).__onRequestOptions ?? []) as Array<{
    secrets?: unknown[];
  }>;

// ---------------------------------------------------------------------------
// firebase-functions/params mock — defineSecret is a no-op string stub
// ---------------------------------------------------------------------------
jest.mock("firebase-functions/params", () => ({
  defineSecret: jest.fn((name: string) => name),
}));

// ---------------------------------------------------------------------------
// firebase-functions mock — silence logger
// ---------------------------------------------------------------------------
jest.mock("firebase-functions", () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// ---------------------------------------------------------------------------
// Stripe mock — constructEvent is the primary control point
// ---------------------------------------------------------------------------
const mockConstructEvent = jest.fn();
const mockChargesRetrieve = jest.fn();
const mockRefundsList = jest.fn();
const mockTransfersRetrieve = jest.fn();
const mockCreateReversal = jest.fn();
const mockListReversals = jest.fn();
const mockTransfersCreate = jest.fn();
const mockTransfersList = jest.fn();

const mockV2AccountsRetrieve = jest.fn();

jest.mock("stripe", () => {
  return jest.fn().mockImplementation(() => ({
    webhooks: { constructEvent: mockConstructEvent },
    // The dispute handler acts on the dispute as Stripe holds it now; here
    // that is the event's own object.
    disputes: {
      retrieve: (..._a: unknown[]) =>
        Promise.resolve(mockConstructEvent.mock.results.at(-1)?.value?.data?.object),
    },
    charges: { retrieve: mockChargesRetrieve },
    refunds: { list: mockRefundsList },
    transfers: {
      retrieve: mockTransfersRetrieve,
      createReversal: mockCreateReversal,
      listReversals: mockListReversals,
      create: mockTransfersCreate,
      list: mockTransfersList,
    },
    subscriptions: { retrieve: mockSubscriptionsRetrieve },
    invoices: { retrieve: mockInvoicesRetrieve },
    v2: { core: { accounts: { retrieve: mockV2AccountsRetrieve } } },
  }));
});

/**
 * The authoritative v2 read behind account.updated. The event payload's v1
 * charges_enabled / payouts_enabled no longer decide the house status.
 */
function v2RecipientAccount(
  id: string,
  transfersStatus: "active" | "pending" | "restricted" | "unsupported",
  requirementEntries: Array<{ description: string; deadline: string }> = [],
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

// ---------------------------------------------------------------------------
// Imports — after all mocks
// ---------------------------------------------------------------------------
import { logger } from "firebase-functions";

import {
  stripeWebhook,
  handleStripeConnectWebhook,
} from "../../webhooks/stripeWebhook";

// ---------------------------------------------------------------------------
// req / res factory helpers
// ---------------------------------------------------------------------------
const makeReq = (body: any = {}, headers: any = {}) => ({
  method: "POST",
  body,
  headers: { "stripe-signature": "valid-sig", ...headers },
  rawBody: Buffer.from(JSON.stringify(body)),
  hostname: "us-central1-myapp.cloudfunctions.net",
  protocol: "https",
  query: {},
  path: "/stripeWebhook",
});

const makeRes = () => {
  const res: any = {};
  res.status = jest.fn(() => res);
  res.send = jest.fn(() => res);
  res.json = jest.fn(() => res);
  res.redirect = jest.fn(() => res);
  return res;
};

// ---------------------------------------------------------------------------
// Firestore collection helper — wire up a fresh in-memory collection per test
// ---------------------------------------------------------------------------
function wireCollection(
  whereResultsByCollection: Record<
    string,
    Array<{ id: string; data: Record<string, any> }>
  >,
) {
  mockCollectionFn.mockImplementation((col: string) => {
    const whereSnap = mockBuildQuerySnap(whereResultsByCollection[col] ?? []);
    return {
      where: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue(whereSnap),
          }),
          get: jest.fn().mockResolvedValue(whereSnap),
        }),
        limit: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue(whereSnap),
        }),
        get: jest.fn().mockResolvedValue(whereSnap),
      }),
      doc: jest.fn().mockReturnValue({
        get: mockDocGet,
        update: mockDocUpdate,
        set: mockDocSet,
      }),
    };
  });
}

// ---------------------------------------------------------------------------
// Reset between tests
// ---------------------------------------------------------------------------
beforeEach(() => {
  jest.clearAllMocks();
  mockWhereResults = [];

  // Default: idempotency transaction returns "not yet processed"
  mockRunTransaction.mockImplementation(
    async (fn: (txn: any) => Promise<any>) => {
      const txn = {
        get: jest.fn().mockResolvedValue({
          exists: false,
          get: (_field: string) => undefined,
          data: () => undefined,
        }),
        set: jest.fn(),
        // A real Firestore transaction has update(). Omitting it made the
        // rentApplied decrement transaction throw "txn.update is not a
        // function", which the handler's old blanket 200 swallowed — so these
        // tests passed while the rentOwed decrement never ran.
        update: jest.fn(),
      };
      return fn(txn);
    },
  );

  // Default: no Stripe signature errors
  mockConstructEvent.mockImplementation(
    (_body: any, _sig: any, _secret: any) => ({
      id: "evt_test_default",
      type: "unknown.event",
      account: undefined,
      data: { object: {} },
    }),
  );

  // Default: quiet collection mock (empty results)
  wireCollection({});

  // Default: batch resolves successfully (no-op until test overrides collection)
  mockBatchCommit.mockResolvedValue(undefined);

  // Default: Stripe's current state is the delivered event's own subscription,
  // when the handler asks for that one (the subscription handlers re-read it).
  // Anything else gets a subscription with no userId in metadata
  // → resolveOperatorUid returns null → house update is skipped in non-B8 tests
  mockSubscriptionsRetrieve.mockImplementation(async (id: string) => {
    const returned = mockConstructEvent.mock.results.filter((r) => r.type === "return");
    const object = returned[returned.length - 1]?.value?.data?.object;
    if (object && object.id === id) return object;
    return { id: "sub_default", status: "active", metadata: {}, items: { data: [] } };
  });
  mockInvoicesRetrieve.mockImplementation(async (id: string) => ({ id, status: "open" }));

  // A test-mode deployment with all four signing secrets bound — what both
  // deployed functions actually get. All four matter: with only the live/platform
  // vars set, `delete process.env.STRIPE_TEST_WEBHOOK_SECRET` in the 500 tests
  // below is a no-op and STRIPE_CONNECT_TEST_WEBHOOK_SECRET goes unexercised.
  //
  // The key is sk_test_, so deployedStripeMode() is 'test': candidates are ordered
  // test-first, the test secret is the one that verifies, and an event with no
  // `livemode` field counts as test-mode. That is the combination
  // verifyStripeWebhook requires, which is why fixtures here need no `livemode`.
  process.env.STRIPE_SECRET_KEY = "sk_test_fake";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_fake";
  process.env.STRIPE_TEST_WEBHOOK_SECRET = "whsec_test_fake";
  process.env.STRIPE_CONNECT_WEBHOOK_SECRET = "whsec_connect_fake";
  process.env.STRIPE_CONNECT_TEST_WEBHOOK_SECRET = "whsec_connect_test_fake";
});

// ===========================================================================
// stripeWebhook — basic routing
// ===========================================================================

describe("stripeWebhook — signature verification", () => {
  it("returns 400 when stripe-signature header is missing", async () => {
    const req = makeReq({}, {}); // override to remove sig header
    (req.headers)["stripe-signature"] = undefined;
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith(
      expect.stringContaining("Missing stripe-signature"),
    );
  });

  it("returns 400 when constructEvent throws (invalid signature)", async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error(
        "No signatures found matching the expected signature for payload",
      );
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.send).toHaveBeenCalledWith(
      expect.stringContaining("Webhook Error"),
    );
  });
  // The 500 path, which the beforeEach above otherwise never reaches because it
  // configures all four secrets. BOTH platform vars have to be deleted for this
  // to be the no-secret case — deleting one leaves the other as a live candidate.
  // A missing secret is server misconfiguration: Stripe retries 500s, so the
  // event survives until the secret is set, where a 400 would have blamed the
  // sender for a local problem.
  it("returns 500 — not 400 — when no signing secret is configured", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_TEST_WEBHOOK_SECRET;

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    // constructEvent must never run: there is nothing to verify against, and
    // letting it run is what produced a misleading "invalid signature".
    expect(mockConstructEvent).not.toHaveBeenCalled();
  });

  it("does not leak the variable name into the 500 response body", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    delete process.env.STRIPE_TEST_WEBHOOK_SECRET;

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    // The name is useful in logs and useless to an unauthenticated caller.
    expect(res.send).toHaveBeenCalledWith(
      expect.not.stringContaining("STRIPE_"),
    );
  });


  it("returns 405 for non-POST requests", async () => {
    const req = { ...makeReq(), method: "GET" };
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(405);
  });

  it("returns 200 with received:true on a valid but unhandled event type", async () => {
    mockConstructEvent.mockReturnValue({
      id: "evt_test_1",
      type: "some.unhandled.event",
      account: undefined,
      data: { object: {} },
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ received: true }),
    );
  });

  it("skips processing and returns 200 when event was already processed (idempotency)", async () => {
    mockConstructEvent.mockReturnValue({
      id: "evt_duplicate",
      type: "payment_intent.succeeded",
      account: undefined,
      data: {
        object: { id: "pi_1", amount: 1000, currency: "usd", metadata: {} },
      },
    });

    // Transaction reports the event already exists
    mockRunTransaction.mockImplementation(
      async (fn: (txn: any) => Promise<any>) => {
        const txn = {
          get: jest.fn().mockResolvedValue({
            exists: true,
            // legacy marker: no status field -> treated as done
            get: (_f: string) => undefined,
          }),
          set: jest.fn(),
        };
        return fn(txn);
      },
    );

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ received: true, duplicate: true }),
    );
  });
});

// ===========================================================================
// stripeWebhook — customer.subscription.updated
// ===========================================================================

describe("stripeWebhook — customer.subscription.updated", () => {
  const subscriptionId = "sub_test_123";
  const houseId = "house_abc";
  const firestoreSubDoc = {
    id: "subDoc1",
    data: {
      houseId,
      stripeCustomerId: "cus_fake",
      stripeSubscriptionId: subscriptionId,
      status: "active",
      currentPeriodEnd: new Date().toISOString(),
      planId: "price_old",
      guestCount: 5,
    },
  };

  const makeSubscriptionEvent = (overrides: Record<string, any> = {}) => ({
    id: "evt_sub_updated",
    type: "customer.subscription.updated",
    account: undefined,
    data: {
      object: {
        id: subscriptionId,
        status: "active",
        billing_cycle_anchor: Math.floor(Date.now() / 1000) + 2592000, // 30 days from now
        items: { data: [{ price: { id: "price_new" } }] },
        metadata: { guestCount: "6" },
        ...overrides,
      },
    },
  });

  // The subscriptions collection returns the test doc; everything else is empty.
  const wireSubscriptionDoc = (subDocRef: { update: jest.Mock; set: jest.Mock }) =>
    mockCollectionFn.mockImplementation((col: string) => ({
      where: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue(
            col === "subscriptions"
              ? { empty: false, docs: [{ id: firestoreSubDoc.id, data: () => firestoreSubDoc.data, ref: subDocRef }] }
              : { empty: true, docs: [] },
          ),
        }),
        where: jest.fn().mockReturnValue({ get: jest.fn().mockResolvedValue({ empty: true, docs: [] }) }),
        get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
      }),
      doc: jest.fn().mockReturnValue({
        get: jest.fn().mockResolvedValue({ exists: false }),
        update: jest.fn(),
        set: jest.fn(),
      }),
    }));

  it("updates subscription status in Firestore on customer.subscription.updated", async () => {
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };

    mockConstructEvent.mockReturnValue(makeSubscriptionEvent());

    // Wire subscriptions collection to return the test doc
    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "subscriptions") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: firestoreSubDoc.id,
                    data: () => firestoreSubDoc.data,
                    ref: subDocRef,
                  },
                ],
              }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: mockDocGet,
            update: mockUpdate,
            set: mockDocSet,
          }),
        };
      }
      // users / houses — empty results
      return {
        where: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "active",
        planId: "price_new",
        guestCount: 6,
      }),
    );
  });

  it("sends FCM notification when subscription transitions to past_due", async () => {
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };

    // Existing status is "active", incoming is "past_due" — should notify
    const existingDoc = { ...firestoreSubDoc.data, status: "active" };

    mockConstructEvent.mockReturnValue(
      makeSubscriptionEvent({ status: "past_due" }),
    );

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "subscriptions") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: firestoreSubDoc.id,
                    data: () => existingDoc,
                    ref: subDocRef,
                  },
                ],
              }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: mockDocGet,
            update: mockUpdate,
            set: mockDocSet,
          }),
        };
      }
      if (col === "users") {
        return {
          where: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
            }),
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "past_due" }),
    );
  });

  it("returns 200 without crashing when subscription is not found in Firestore", async () => {
    mockConstructEvent.mockReturnValue(makeSubscriptionEvent());

    // subscriptions returns empty
    wireCollection({ subscriptions: [] });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("stores the item's period end as currentPeriodEnd, not the cycle's start", async () => {
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };
    const periodEnd = Math.floor(Date.now() / 1000) + 2592000;

    mockConstructEvent.mockReturnValue(
      makeSubscriptionEvent({
        billing_cycle_anchor: Math.floor(Date.now() / 1000),
        items: { data: [{ id: "si_1", price: { id: "price_new" }, current_period_end: periodEnd }] },
      }),
    );
    wireSubscriptionDoc(subDocRef);

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ currentPeriodEnd: new Date(periodEnd * 1000).toISOString() }),
    );
  });

  it("leaves currentPeriodEnd alone when the event carries no period end", async () => {
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };

    mockConstructEvent.mockReturnValue(makeSubscriptionEvent());
    wireSubscriptionDoc(subDocRef);

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: "active" }));
    expect(mockUpdate.mock.calls[0][0]).not.toHaveProperty("currentPeriodEnd");
  });

  it("handles a single-item tier subscription (no houseItemId/guestItemId) without throwing", async () => {
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };

    // Single line item carrying a tier price, plus tier metadata — mirrors a
    // subscription created via createTierSubscription.
    mockConstructEvent.mockReturnValue(
      makeSubscriptionEvent({
        items: {
          data: [{ id: "si_tier", price: { id: "price_tier_starter" } }],
        },
        metadata: {
          userId: "user_op",
          houseType: "traditional",
          tier: "starter",
        },
      }),
    );

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "subscriptions") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: firestoreSubDoc.id,
                    data: () => firestoreSubDoc.data,
                    ref: subDocRef,
                  },
                ],
              }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: mockDocGet,
            update: mockUpdate,
            set: mockDocSet,
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    // planId reconciled from the single tier line item; guestCount falls back to
    // the existing doc value since tier subs carry no per-guest quantity.
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "active",
        planId: "price_tier_starter",
        guestCount: 5,
      }),
    );
  });
});

// ===========================================================================
// stripeWebhook — payment_intent.succeeded
// ===========================================================================

describe("stripeWebhook — payment_intent.succeeded", () => {
  it("writes payment doc and decrements guest balance", async () => {
    const guestId = "guest_1";
    const houseId = "house_1";
    const userId = "user_1";

    const mockGuestUpdate = jest.fn().mockResolvedValue(undefined);
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);
    // The rentOwed decrement runs inside its own transaction so it applies
    // exactly once per PaymentIntent. Route txn.update to the guest mock this
    // test already asserts on, dropping the ref argument.
    const mockTxnSet = jest.fn();
    mockRunTransaction.mockImplementation(async (fn: (txn: any) => any) =>
      fn({
        get: jest.fn().mockResolvedValue({
          exists: false,
          get: (_field: string) => undefined,
        }),
        set: mockTxnSet,
        update: (_ref: any, data: any) => mockGuestUpdate(data),
      }),
    );
    const mockUserGet = jest.fn().mockResolvedValue({
      exists: true,
      data: () => ({ messagingToken: [] }),
    });

    mockConstructEvent.mockReturnValue({
      id: "evt_pi_succeeded",
      type: "payment_intent.succeeded",
      account: undefined,
      data: {
        object: {
          id: "pi_test_1",
          amount: 50000, // $500.00
          currency: "usd",
          metadata: { guestId, houseId },
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "guests") {
        return {
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({
              exists: true,
              data: () => ({
                userId,
                firstName: "Jane",
                lastName: "Doe",
                balance: 600,
                houseId,
                rentDueDate: "2026-06-30",
              }),
            }),
            update: mockGuestUpdate,
          }),
        };
      }
      if (col === "payments") {
        return {
          doc: jest.fn().mockReturnValue({
            set: mockPaymentSet,
            update: jest.fn(),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      if (col === "users") {
        return {
          doc: jest.fn().mockReturnValue({ get: mockUserGet }),
          where: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
            }),
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    // Payment doc is written first with merge:true, before the guest is read,
    // so it cannot carry dueDate.
    expect(mockPaymentSet).toHaveBeenCalledWith(
      expect.objectContaining({
        stripePaymentIntentId: "pi_test_1",
        // Cents (#82); the webhook used to write dollars here.
        amount: 50000,
        status: "succeeded",
        houseId,
        guestId,
      }),
      { merge: true },
    );
    expect(mockPaymentSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ dueDate: expect.anything() }),
      expect.anything(),
    );
    // The guest's rentDueDate captured at charge time (#34 on-time rate) rides
    // on the decrement transaction's set.
    expect(mockTxnSet).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        rentApplied: true,
        rentAppliedAmountCents: 50000,
        dueDate: "2026-06-30",
      }),
      { merge: true },
    );
    // Guest rentOwed is atomically decremented by the paid amount in cents.
    expect(mockGuestUpdate).toHaveBeenCalledWith({
      rentOwed: { __increment: -50000 },
    });
  });

  it("overwrites restore fields a client pre-set on the payment record (XL-3)", async () => {
    const guestId = "guest_1";
    const houseId = "house_1";
    const userId = "user_1";

    const mockGuestUpdate = jest.fn().mockResolvedValue(undefined);
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);
    // The rentOwed decrement runs inside its own transaction so it applies
    // exactly once per PaymentIntent. Route txn.update to the guest mock this
    // test already asserts on, dropping the ref argument.
    const mockTxnSet = jest.fn();
    mockRunTransaction.mockImplementation(async (fn: (txn: any) => any) =>
      fn({
        // A record a client created before paying, with server-only fields set.
        get: jest.fn().mockResolvedValue({
          exists: true,
          get: (field: string) =>
            ({
              status: "pending",
              refundRestoredCents: 9_999_999,
              disputeRestoredCents: 9_999_999,
              disputeRestores: { dp_fake: 50000 },
              refundRestoreEventMs: 9_999_999_999_999,
              refundRestoreAsOfMs: 9_999_999_999_999,
            })[field],
        }),
        set: mockTxnSet,
        update: (_ref: any, data: any) => mockGuestUpdate(data),
      }),
    );
    const mockUserGet = jest.fn().mockResolvedValue({
      exists: true,
      data: () => ({ messagingToken: [] }),
    });

    mockConstructEvent.mockReturnValue({
      id: "evt_pi_succeeded",
      type: "payment_intent.succeeded",
      account: undefined,
      data: {
        object: {
          id: "pi_test_1",
          amount: 50000, // $500.00
          currency: "usd",
          metadata: { guestId, houseId },
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "guests") {
        return {
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({
              exists: true,
              data: () => ({
                userId,
                firstName: "Jane",
                lastName: "Doe",
                balance: 600,
                houseId,
                rentDueDate: "2026-06-30",
              }),
            }),
            update: mockGuestUpdate,
          }),
        };
      }
      if (col === "payments") {
        return {
          doc: jest.fn().mockReturnValue({
            set: mockPaymentSet,
            update: jest.fn(),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      if (col === "users") {
        return {
          doc: jest.fn().mockReturnValue({ get: mockUserGet }),
          where: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
            }),
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockTxnSet).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        rentApplied: true,
        rentAppliedAmountCents: 50000,
        refundRestoredCents: 0,
        disputeRestoredCents: 0,
        disputeRestores: "__FieldValue.delete__",
        refundRestoreEventMs: "__FieldValue.delete__",
        refundRestoreAsOfMs: "__FieldValue.delete__",
      }),
      { merge: true },
    );
    expect(mockGuestUpdate).toHaveBeenCalledWith({
      rentOwed: { __increment: -50000 },
    });
  });

  it("keeps the time a failed refund reconciled first read Stripe (XL-3)", async () => {
    const guestId = "guest_1";
    const houseId = "house_1";
    const userId = "user_1";

    const mockGuestUpdate = jest.fn().mockResolvedValue(undefined);
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);
    // The rentOwed decrement runs inside its own transaction so it applies
    // exactly once per PaymentIntent. Route txn.update to the guest mock this
    // test already asserts on, dropping the ref argument.
    const mockTxnSet = jest.fn();
    mockRunTransaction.mockImplementation(async (fn: (txn: any) => any) =>
      fn({
        // A record a client created before paying, with server-only fields set.
        get: jest.fn().mockResolvedValue({
          exists: true,
          get: (field: string) =>
            ({
              status: "pending",
              refundRestoredCents: 9_999_999,
              disputeRestoredCents: 9_999_999,
              disputeRestores: { dp_fake: 50000 },
              refundRestoreEventMs: 9_999_999_999_999,
              refundRestoreAsOfMs: 1_700_000_000_000, // a past Stripe read
            })[field],
        }),
        set: mockTxnSet,
        update: (_ref: any, data: any) => mockGuestUpdate(data),
      }),
    );
    const mockUserGet = jest.fn().mockResolvedValue({
      exists: true,
      data: () => ({ messagingToken: [] }),
    });

    mockConstructEvent.mockReturnValue({
      id: "evt_pi_succeeded",
      type: "payment_intent.succeeded",
      account: undefined,
      data: {
        object: {
          id: "pi_test_1",
          amount: 50000, // $500.00
          currency: "usd",
          metadata: { guestId, houseId },
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "guests") {
        return {
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({
              exists: true,
              data: () => ({
                userId,
                firstName: "Jane",
                lastName: "Doe",
                balance: 600,
                houseId,
                rentDueDate: "2026-06-30",
              }),
            }),
            update: mockGuestUpdate,
          }),
        };
      }
      if (col === "payments") {
        return {
          doc: jest.fn().mockReturnValue({
            set: mockPaymentSet,
            update: jest.fn(),
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      if (col === "users") {
        return {
          doc: jest.fn().mockReturnValue({ get: mockUserGet }),
          where: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
            }),
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const written = mockTxnSet.mock.calls.find(([, data]) => data.rentApplied === true)?.[1];
    expect(written).toBeDefined();
    expect("refundRestoreAsOfMs" in written).toBe(false);
    expect(written.disputeRestoreUndone).toBe("__FieldValue.delete__");
    expect(mockGuestUpdate).toHaveBeenCalledWith({
      rentOwed: { __increment: -50000 },
    });
  });
  it("reconciles the auto-pay attempt record named in metadata", async () => {
    const guestId = "guest_auto";
    const houseId = "house_1";
    const attemptId = `${guestId}_2026-11`;

    const mockAttemptSet = jest.fn().mockResolvedValue(undefined);
    const mockAttemptDoc = jest.fn().mockReturnValue({
      set: mockAttemptSet,
      update: jest.fn(),
    });

    mockConstructEvent.mockReturnValue({
      id: "evt_pi_autopay",
      type: "payment_intent.succeeded",
      account: undefined,
      data: {
        object: {
          id: "pi_auto_1",
          amount: 50000,
          currency: "usd",
          metadata: {
            guestId,
            houseId,
            rentAttemptId: attemptId,
            autoPayPeriod: "2026-11",
          },
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "rent-collection-attempts") {
        return { doc: mockAttemptDoc };
      }
      if (col === "guests") {
        return {
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({
              exists: true,
              data: () => ({ userId: "user_1", firstName: "Jane", lastName: "Doe", houseId }),
            }),
            update: jest.fn().mockResolvedValue(undefined),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn().mockResolvedValue(undefined),
        }),
      };
    });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockAttemptDoc).toHaveBeenCalledWith(attemptId);
    expect(mockAttemptSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "charged",
        paymentIntentId: "pi_auto_1",
        needsReconciliation: false,
      }),
      { merge: true },
    );
  });


  it("still writes partial payment doc when metadata is missing", async () => {
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);

    mockConstructEvent.mockReturnValue({
      id: "evt_pi_no_meta",
      type: "payment_intent.succeeded",
      account: undefined,
      data: {
        object: {
          id: "pi_no_meta",
          amount: 10000,
          currency: "usd",
          metadata: {}, // no guestId / houseId
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "payments") {
        return {
          doc: jest
            .fn()
            .mockReturnValue({
              set: mockPaymentSet,
              update: jest.fn(),
              get: jest.fn().mockResolvedValue({ exists: false }),
            }),
        };
      }
      return {
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockPaymentSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "succeeded",
        houseId: null,
        guestId: null,
      }),
      { merge: true },
    );
  });
});

// ===========================================================================
// stripeWebhook — charge.refunded (#35 refund netting)
// ===========================================================================

describe("stripeWebhook — charge.refunded", () => {
  // These tests are about the payment doc; the charge was never transferred
  // to a house, so there is nothing to reverse.
  beforeEach(() => {
    mockChargesRetrieve.mockResolvedValue({
      id: "ch_test_1",
      amount: 50000,
      application_fee_amount: null,
      transfer: null,
    });
    mockRefundsList.mockResolvedValue({ data: [] });
  });

  it("merges refundedAmountCents onto the payment doc (string payment_intent)", async () => {
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);

    mockConstructEvent.mockReturnValue({
      id: "evt_charge_refunded",
      type: "charge.refunded",
      account: undefined,
      data: {
        object: {
          id: "ch_test_1",
          payment_intent: "pi_test_1",
          amount: 50000,
          amount_refunded: 15000, // $150 refunded (cents)
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "payments") {
        return {
          doc: jest
            .fn()
            .mockReturnValue({
              set: mockPaymentSet,
              update: jest.fn(),
              get: jest.fn().mockResolvedValue({ exists: false }),
            }),
        };
      }
      return {
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockPaymentSet).toHaveBeenCalledWith(
      expect.objectContaining({ refundedAmountCents: 15000 }),
      { merge: true },
    );
    // ...and puts the refund back on the resident's balance (#198), with the
    // event's time for the failed-refund guard (absent in this payload).
    expect(mockRestoreRefundedRent).toHaveBeenCalledWith(
      expect.anything(),
      "pi_test_1",
      15000,
      undefined,
    );
  });

  it("resolves payment_intent from an expanded object form", async () => {
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);

    mockConstructEvent.mockReturnValue({
      id: "evt_charge_refunded_obj",
      type: "charge.refunded",
      account: undefined,
      data: {
        object: {
          id: "ch_test_2",
          payment_intent: { id: "pi_test_2" }, // expanded object
          amount: 20000,
          amount_refunded: 20000,
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "payments") {
        return {
          doc: jest
            .fn()
            .mockReturnValue({
              set: mockPaymentSet,
              update: jest.fn(),
              get: jest.fn().mockResolvedValue({ exists: false }),
            }),
        };
      }
      return {
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockPaymentSet).toHaveBeenCalledWith(
      expect.objectContaining({ refundedAmountCents: 20000 }),
      { merge: true },
    );
  });

  it("no-ops (no write) when the charge has no payment_intent", async () => {
    const mockPaymentSet = jest.fn().mockResolvedValue(undefined);

    mockConstructEvent.mockReturnValue({
      id: "evt_charge_refunded_no_pi",
      type: "charge.refunded",
      account: undefined,
      data: {
        object: {
          id: "ch_test_3",
          payment_intent: null,
          amount: 10000,
          amount_refunded: 10000,
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "payments") {
        return {
          doc: jest
            .fn()
            .mockReturnValue({
              set: mockPaymentSet,
              update: jest.fn(),
              get: jest.fn().mockResolvedValue({ exists: false }),
            }),
        };
      }
      return {
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockPaymentSet).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// stripeWebhook — transfer reversals for refunds and disputes
//
// The unit behaviour is in transferReversals.test.ts; these check the webhook
// actually invokes it and that a Stripe failure releases the event for retry.
// ===========================================================================

describe("stripeWebhook — transfer reversals", () => {
  const paymentsOnly = () =>
    mockCollectionFn.mockImplementation(() => ({
      doc: jest.fn().mockReturnValue({
        set: jest.fn().mockResolvedValue(undefined),
        update: jest.fn(),
        get: jest.fn().mockResolvedValue({ exists: false }),
      }),
      where: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        // refundPaybacks for the charge (refundPaybackOwed.ts): none owed.
        get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
      }),
    }));

  beforeEach(() => {
    paymentsOnly();
    mockChargesRetrieve.mockResolvedValue({
      id: "ch_rent",
      amount: 50000,
      application_fee_amount: 1500,
      transfer: "tr_rent",
      metadata: {},
    });
    mockTransfersRetrieve.mockResolvedValue({
      id: "tr_rent",
      amount: 50000,
      amount_reversed: 0,
      destination: "acct_house",
    });
    mockListReversals.mockResolvedValue({ data: [] });
    mockRefundsList.mockResolvedValue({
      data: [{ id: "re_1", amount: 50000, status: "succeeded", transfer_reversal: null }],
    });
    mockCreateReversal.mockResolvedValue({ id: "trr_1" });
    mockTransfersList.mockResolvedValue({ data: [] });
    mockTransfersCreate.mockResolvedValue({ id: "tr_restore" });
  });

  const deliver = async (type: string, object: Record<string, unknown>) => {
    mockConstructEvent.mockReturnValue({ id: `evt_${type}`, type, account: undefined, data: { object } });
    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);
    return res;
  };

  it("charge.refunded reverses the house's net share of the refund", async () => {
    const res = await deliver("charge.refunded", {
      id: "ch_rent",
      payment_intent: "pi_rent",
      amount: 50000,
      amount_refunded: 50000,
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockCreateReversal).toHaveBeenCalledWith(
      "tr_rent",
      expect.objectContaining({ amount: 48500 }),
      { idempotencyKey: "refund-reversal-re_1" },
    );
  });

  it("reverses the house's share even when putting the refund back on the balance fails", async () => {
    mockRestoreRefundedRent.mockRejectedValueOnce(new Error("unavailable"));
    await deliver("charge.refunded", {
      id: "ch_rent",
      payment_intent: "pi_rent",
      amount: 50000,
      amount_refunded: 50000,
    });

    expect(mockCreateReversal).toHaveBeenCalledTimes(1);
  });

  it("charge.refund.updated reverses a refund that has now settled", async () => {
    const res = await deliver("charge.refund.updated", {
      id: "re_1",
      charge: "ch_rent",
      status: "succeeded",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockCreateReversal).toHaveBeenCalledTimes(1);
  });

  it("charge.dispute.created pulls the house's net share", async () => {
    const res = await deliver("charge.dispute.created", {
      id: "dp_1",
      charge: "ch_rent",
      amount: 50000,
      status: "needs_response",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockCreateReversal).toHaveBeenCalledWith(
      "tr_rent",
      expect.objectContaining({ amount: 48500, metadata: expect.objectContaining({ disputeId: "dp_1" }) }),
      { idempotencyKey: "dispute-reversal-dp_1" },
    );
  });

  it("charge.dispute.closed (won) returns what the dispute reversal took", async () => {
    mockListReversals.mockResolvedValue({
      data: [{ id: "trr_d", amount: 48500, currency: "usd", metadata: { disputeId: "dp_1" } }],
    });

    const res = await deliver("charge.dispute.closed", {
      id: "dp_1",
      charge: "ch_rent",
      amount: 50000,
      status: "won",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockTransfersCreate).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 48500, destination: "acct_house" }),
      { idempotencyKey: "dispute-restore-dp_1" },
    );
  });

  it("charge.dispute.funds_withdrawn pulls the house's share (an inquiry that escalated)", async () => {
    const res = await deliver("charge.dispute.funds_withdrawn", {
      id: "dp_1",
      charge: "ch_rent",
      amount: 50000,
      status: "needs_response",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockCreateReversal).toHaveBeenCalledWith(
      "tr_rent",
      expect.objectContaining({ amount: 48500, metadata: expect.objectContaining({ disputeId: "dp_1" }) }),
      { idempotencyKey: "dispute-reversal-dp_1" },
    );
    expect(mockRecordDisputeStage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: "dp_1" }),
      expect.objectContaining({ chargeId: "ch_rent" }),
      "chargeback",
    );
  });

  it("charge.dispute.created for an inquiry takes no money", async () => {
    const res = await deliver("charge.dispute.created", {
      id: "dp_1",
      charge: "ch_rent",
      amount: 50000,
      status: "warning_needs_response",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockCreateReversal).not.toHaveBeenCalled();
    expect(mockRecordDisputeStage.mock.calls[0][3]).toBe("inquiry");
  });

  it("charge.dispute.closed (lost) puts the rent back on the resident's balance", async () => {
    mockChargesRetrieve.mockResolvedValue({
      id: "ch_rent",
      amount: 50000,
      application_fee_amount: 1500,
      transfer: "tr_rent",
      payment_intent: "pi_rent",
      metadata: {},
    });

    const res = await deliver("charge.dispute.closed", {
      id: "dp_1",
      charge: "ch_rent",
      amount: 50000,
      status: "lost",
    });

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockRestoreDisputedRent).toHaveBeenCalledWith(expect.anything(), "pi_rent", "dp_1", 50000);
    expect(mockTransfersCreate).not.toHaveBeenCalled();
    expect(mockRecordDisputeStage.mock.calls[0][3]).toBe("lost");
  });

  it("a Stripe failure while reversing releases the event for retry", async () => {
    mockCreateReversal.mockRejectedValue(new Error("rate_limit"));

    const res = await deliver("charge.refunded", {
      id: "ch_rent",
      payment_intent: "pi_rent",
      amount: 50000,
      amount_refunded: 50000,
    });

    expect(res.status).toHaveBeenCalledWith(500);
  });
});

// ===========================================================================
// stripeWebhook — invoice.payment_succeeded
// ===========================================================================

describe("stripeWebhook — invoice.payment_succeeded", () => {
  it("updates subscription status to active", async () => {
    const stripeSubscriptionId = "sub_invoice_1";
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };

    mockConstructEvent.mockReturnValue({
      id: "evt_invoice_ok",
      type: "invoice.payment_succeeded",
      account: undefined,
      data: {
        object: {
          id: "in_test_1",
          attempt_count: 1,
          next_payment_attempt: null,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: stripeSubscriptionId },
          },
          lines: {
            data: [
              { period: { end: Math.floor(Date.now() / 1000) + 2592000 } },
            ],
          },
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "subscriptions") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: "subDoc1",
                    data: () => ({ houseId: "house_1" }),
                    ref: subDocRef,
                  },
                ],
              }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: mockDocGet,
            update: mockUpdate,
            set: mockDocSet,
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: "active" }),
    );
  });
});

// ===========================================================================
// stripeWebhook — customer.subscription.deleted
// ===========================================================================

describe("stripeWebhook — customer.subscription.deleted", () => {
  it("updates subscription status to canceled", async () => {
    const stripeSubscriptionId = "sub_deleted_1";
    const canceledAt = Math.floor(Date.now() / 1000) - 3600;
    const mockUpdate = jest.fn().mockResolvedValue(undefined);
    const subDocRef = { update: mockUpdate, set: jest.fn() };

    mockConstructEvent.mockReturnValue({
      id: "evt_sub_deleted",
      type: "customer.subscription.deleted",
      account: undefined,
      data: {
        object: {
          id: stripeSubscriptionId,
          canceled_at: canceledAt,
          status: "canceled",
          items: { data: [] },
          metadata: {},
        },
      },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "subscriptions") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: "subDoc2",
                    data: () => ({ houseId: "house_2" }),
                    ref: subDocRef,
                  },
                ],
              }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: mockDocGet,
            update: mockUpdate,
            set: mockDocSet,
          }),
        };
      }
      if (col === "users") {
        return {
          where: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "canceled",
        canceledAt: new Date(canceledAt * 1000).toISOString(),
      }),
    );
  });
});

// ===========================================================================
// stripeWebhook — account.updated (Connect)
// ===========================================================================

describe("stripeWebhook — account.updated", () => {
  it("updates house stripeStatus to active when the transfers capability is active", async () => {
    const stripeAccountId = "acct_test_1";
    const houseDocId = "house_connect_1";
    const mockHouseUpdate = jest.fn().mockResolvedValue(undefined);

    // The payload reports charges_enabled: false, as every healthy recipient
    // account does. Only the authoritative read grants `active`.
    mockConstructEvent.mockReturnValue({
      id: "evt_acct_updated",
      type: "account.updated",
      account: stripeAccountId,
      data: {
        object: {
          id: stripeAccountId,
          charges_enabled: false,
          payouts_enabled: false,
        },
      },
    });
    mockV2AccountsRetrieve.mockResolvedValue(
      v2RecipientAccount(stripeAccountId, "active"),
    );

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "houses") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: houseDocId,
                    data: () => ({ stripeAccountId, stripeAccountApi: "v2", stripeStatus: "pending" }),
                    ref: { update: mockHouseUpdate, set: jest.fn() },
                  },
                ],
              }),
            }),
          }),
          doc: jest
            .fn()
            .mockReturnValue({ update: mockHouseUpdate, set: jest.fn() }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockV2AccountsRetrieve).toHaveBeenCalledWith(stripeAccountId, {
      include: ["configuration.recipient", "requirements"],
    });
    expect(mockHouseUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "active",
        stripeChargesEnabled: true,
        stripePayoutsEnabled: true,
      }),
    );
  });

  it("sets stripeStatus to restricted when the transfers capability is restricted", async () => {
    const stripeAccountId = "acct_restricted";
    const mockHouseUpdate = jest.fn().mockResolvedValue(undefined);

    // A payload that would have read as `active` under the old v1 mapping.
    mockConstructEvent.mockReturnValue({
      id: "evt_acct_restricted",
      type: "account.updated",
      account: stripeAccountId,
      data: {
        object: {
          id: stripeAccountId,
          charges_enabled: true,
          payouts_enabled: true,
        },
      },
    });
    mockV2AccountsRetrieve.mockResolvedValue(
      v2RecipientAccount(stripeAccountId, "restricted", [
        { description: "Identity document", deadline: "currently_due" },
      ]),
    );

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "houses") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: "house_r",
                    data: () => ({ stripeAccountId, stripeAccountApi: "v2", stripeStatus: "active" }),
                    ref: { update: mockHouseUpdate, set: jest.fn() },
                  },
                ],
              }),
            }),
          }),
          doc: jest
            .fn()
            .mockReturnValue({ update: mockHouseUpdate, set: jest.fn() }),
        };
      }
      if (col === "users") {
        return {
          where: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
            }),
          }),
          doc: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ exists: false }),
          }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (stripeWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockHouseUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "restricted",
        stripeChargesEnabled: false,
        stripePayoutsEnabled: false,
        stripeRequirements: ["Identity document"],
      }),
    );
  });
});

// ===========================================================================
// handleStripeConnectWebhook — basic tests
// ===========================================================================

describe("handleStripeConnectWebhook", () => {
  it("returns 405 for non-POST requests", async () => {
    const req = { ...makeReq(), method: "GET" };
    const res = makeRes();

    await (handleStripeConnectWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(405);
  });

  it("returns 400 when stripe-signature header is missing", async () => {
    const req = makeReq();
    (req.headers)["stripe-signature"] = undefined;
    const res = makeRes();

    await (handleStripeConnectWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("returns 400 when signature verification fails", async () => {
    mockConstructEvent.mockImplementation(() => {
      throw new Error("Invalid signature");
    });

    const req = makeReq();
    const res = makeRes();

    await (handleStripeConnectWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("handles account.application.deauthorized by marking house as disconnected", async () => {
    const stripeAccountId = "acct_deauth_1";
    const mockHouseUpdate = jest.fn().mockResolvedValue(undefined);

    mockConstructEvent.mockReturnValue({
      id: "evt_deauth",
      type: "account.application.deauthorized",
      account: stripeAccountId,
      data: { object: { id: "app_id" } },
    });

    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "houses") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: "house_deauth",
                    data: () => ({ stripeAccountId, stripeStatus: "active" }),
                    ref: { update: mockHouseUpdate, set: jest.fn() },
                  },
                ],
              }),
            }),
          }),
          doc: jest
            .fn()
            .mockReturnValue({ update: mockHouseUpdate, set: jest.fn() }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (handleStripeConnectWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockHouseUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeStatus: "disconnected",
        stripeChargesEnabled: false,
        stripePayoutsEnabled: false,
      }),
    );
  });

  it("returns 200 for unhandled Connect event types", async () => {
    mockConstructEvent.mockReturnValue({
      id: "evt_unknown_connect",
      type: "some.unknown.connect.event",
      account: undefined,
      data: { object: {} },
    });

    const req = makeReq();
    const res = makeRes();

    await (handleStripeConnectWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ received: true }),
    );
  });

  it("skips processing and returns 200 when the Connect event was already processed (idempotency)", async () => {
    const mockHouseUpdate = jest.fn().mockResolvedValue(undefined);

    mockConstructEvent.mockReturnValue({
      id: "evt_connect_duplicate",
      type: "account.application.deauthorized",
      account: "acct_dup",
      data: { object: { id: "app_id" } },
    });

    // Transaction reports the event already exists.
    mockRunTransaction.mockImplementation(
      async (fn: (txn: any) => Promise<any>) => {
        const txn = {
          get: jest.fn().mockResolvedValue({
            exists: true,
            // legacy marker: no status field -> treated as done
            get: (_f: string) => undefined,
          }),
          set: jest.fn(),
        };
        return fn(txn);
      },
    );

    // If idempotency works, the deauthorization handler (and its house write)
    // must never run.
    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "houses") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: "house_dup",
                    data: () => ({ stripeAccountId: "acct_dup" }),
                    ref: { update: mockHouseUpdate, set: jest.fn() },
                  },
                ],
              }),
            }),
          }),
          doc: jest
            .fn()
            .mockReturnValue({ update: mockHouseUpdate, set: jest.fn() }),
        };
      }
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    });

    const req = makeReq();
    const res = makeRes();

    await (handleStripeConnectWebhook as any)(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ received: true, duplicate: true }),
    );
    expect(mockHouseUpdate).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// B8 — house.subscriptionStatus propagation
//
// These tests verify that subscription lifecycle events not only update the
// subscriptions collection but also batch-write subscriptionStatus (and
// optionally guestGraceEndsAt) to every house document owned by the operator.
// ===========================================================================

// Builds a mockCollectionFn implementation that returns:
//   - houses: one doc, found only by a query its fields really match
//   - subscriptions: one doc linking stripeSubscriptionId → houseId + userId
//   - everything else: empty
// The house defaults to the shape createHouses writes: the operator's uid in
// ownerId/superAdminId, and an admin-record id (not the uid) in adminIds.
const createdHouse = (operatorUid: string) => ({
  subscriptionStatus: "active",
  ownerId: operatorUid,
  superAdminId: operatorUid,
  adminIds: ["admin_record_1"],
  superAdminIds: ["admin_record_1"],
});

function wireHousesForOperator(
  operatorUid: string,
  houseId: string,
  houseDocRef: { update: jest.Mock; set: jest.Mock },
  houseData: Record<string, unknown> = createdHouse(operatorUid),
  operatorMeta?: Record<string, unknown>,
  extras: {
    subDocRef?: { update: jest.Mock; set: jest.Mock };
    operatorTokens?: string[];
    markerSet?: jest.Mock;
  } = {},
) {
  const houseDoc = { id: houseId, data: () => houseData, ref: houseDocRef };
  const matches = (field: string, op: string, value: unknown) => {
    const v = houseData[field];
    if (op === "==") return v === value;
    if (op === "array-contains") return Array.isArray(v) && v.includes(value);
    throw new Error(`unexpected houses query operator ${op}`);
  };

  return (col: string) => {
    if (col === "houses") {
      return {
        where: jest
          .fn()
          .mockImplementation((field: string, op: string, value: unknown) => ({
            get: jest
              .fn()
              .mockResolvedValue(
                matches(field, op, value)
                  ? { empty: false, docs: [houseDoc] }
                  : { empty: true, docs: [] },
              ),
          })),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
          set: jest.fn(),
        }),
      };
    }
    if (col === "subscriptions") {
      return {
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({
              empty: false,
              docs: [
                {
                  id: "subDoc_b8",
                  data: () => ({
                    stripeSubscriptionId: "sub_b8",
                    houseId,
                    userId: operatorUid,
                  }),
                  ref: extras.subDocRef ?? {
                    update: jest.fn().mockResolvedValue(undefined),
                    set: jest.fn(),
                  },
                },
              ],
            }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: mockDocGet,
          update: mockDocUpdate,
          set: mockDocSet,
        }),
      };
    }
    if (col === "webhookEvents" && extras.markerSet) {
      return {
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          set: extras.markerSet,
          update: extras.markerSet,
        }),
      };
    }
    if (col === "users" && operatorMeta) {
      const snap = {
        exists: true,
        data: () => ({
          subscriptionMetadata: operatorMeta,
          messagingToken: extras.operatorTokens ?? [],
        }),
      };
      // isOperatorDoc lets a test's transaction mock answer for this doc only.
      return {
        doc: jest.fn().mockReturnValue({
          isOperatorDoc: true,
          get: jest.fn().mockResolvedValue(snap),
        }),
      };
    }
    // Default — users and any other collections return empty
    return {
      where: jest.fn().mockReturnValue({
        limit: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
        get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        where: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
        }),
      }),
      doc: jest.fn().mockReturnValue({
        get: jest.fn().mockResolvedValue({ exists: false }),
        update: jest.fn(),
        set: jest.fn(),
      }),
    };
  };
}

// ===========================================================================
// Subscription events apply Stripe's current state
//
// Each subscription event re-reads the subscription from Stripe and writes
// that state to the subscriptions doc, the houses and the operator's record,
// so a late, retried or out-of-order event can't move it backwards.
// ===========================================================================

describe("subscription events apply Stripe's current state", () => {
  const operatorUid = "uid_state";
  const houseId = "house_state";
  const JAN_1 = 1767225600;

  /** Answers the operator's doc inside transactions; returns their update mock. */
  const operatorTx = () => {
    const txUpdate = jest.fn();
    mockRunTransaction.mockImplementation(async (fn: (txn: any) => any) =>
      fn({
        get: jest.fn().mockImplementation(async (ref: any) =>
          ref?.isOperatorDoc
            ? ref.get()
            : { exists: false, get: () => undefined, data: () => undefined },
        ),
        set: jest.fn(),
        update: txUpdate,
      }),
    );
    return txUpdate;
  };

  const operatorStatusWrite = (txUpdate: jest.Mock) =>
    txUpdate.mock.calls
      .map((c) => c[1])
      .find((u) => u && "subscriptionMetadata.status" in u);

  const deliver = (type: string, object: Record<string, unknown> = {}) =>
    mockConstructEvent.mockReturnValue({
      id: `evt_state_${type}`,
      type,
      account: undefined,
      data: {
        object: {
          id: "sub_b8",
          items: { data: [] },
          metadata: { userId: operatorUid },
          ...object,
        },
      },
    });

  /** What Stripe says the subscription is now. */
  const stripeNow = (fields: Record<string, unknown>) =>
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      items: { data: [] },
      metadata: { userId: operatorUid },
      ...fields,
    });

  const wire = (
    opts: { houseData?: Record<string, unknown>; tokens?: string[]; markerSet?: jest.Mock } = {},
  ) => {
    const houseRef = { update: jest.fn(), set: jest.fn() };
    const subDocRef = { update: jest.fn().mockResolvedValue(undefined), set: jest.fn() };
    mockCollectionFn.mockImplementation(
      wireHousesForOperator(
        operatorUid,
        houseId,
        houseRef,
        opts.houseData ?? createdHouse(operatorUid),
        { subscriptionId: "sub_b8" },
        { subDocRef, operatorTokens: opts.tokens, markerSet: opts.markerSet },
      ),
    );
    return { houseRef, subDocRef };
  };

  it("an older updated event applies what Stripe has now: canceled stays canceled", async () => {
    const txUpdate = operatorTx();
    const { houseRef, subDocRef } = wire();
    deliver("customer.subscription.updated", { status: "active" });
    stripeNow({ status: "canceled" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(subDocRef.update).toHaveBeenCalledWith(expect.objectContaining({ status: "canceled" }));
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "canceled" }),
    );
    expect(operatorStatusWrite(txUpdate)).toMatchObject({
      "subscriptionMetadata.status": "canceled",
    });
  });

  it("customer.subscription.created is handled like updated", async () => {
    operatorTx();
    const { houseRef } = wire();
    deliver("customer.subscription.created", { status: "incomplete" });
    stripeNow({ status: "trialing" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith("sub_b8", { expand: ["latest_invoice"] });
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "trialing" }),
    );
  });

  it("a trial set to cancel at period end keeps the houses trialing and marks the operator cancelling", async () => {
    const txUpdate = operatorTx();
    const { houseRef } = wire();
    deliver("customer.subscription.updated", { status: "trialing", cancel_at_period_end: true });
    stripeNow({ status: "trialing", cancel_at_period_end: true });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "trialing" }),
    );
    expect(operatorStatusWrite(txUpdate)).toMatchObject({
      "subscriptionMetadata.status": "cancelling",
    });
  });

  it("past due before the failure event arrives still starts grace from the latest invoice", async () => {
    operatorTx();
    const { houseRef } = wire({ tokens: ["tok_operator"] });
    deliver("customer.subscription.updated", { status: "past_due" });
    stripeNow({
      status: "past_due",
      latest_invoice: { id: "in_1", status: "open", status_transitions: { finalized_at: JAN_1 }, created: 1 },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith("sub_b8", { expand: ["latest_invoice"] });
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({
        subscriptionStatus: "past_due",
        guestGraceEndsAt: "2026-01-08T00:00:00.000Z",
      }),
    );
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "tok_operator",
        notification: expect.objectContaining({ title: "Subscription Past Due" }),
      }),
    );
  });

  it("active again clears the grace deadline", async () => {
    operatorTx();
    const { houseRef } = wire({
      houseData: { ...createdHouse(operatorUid), guestGraceEndsAt: "2026-01-08T00:00:00.000Z" },
    });
    deliver("customer.subscription.updated", { status: "active" });
    stripeNow({ status: "active" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({
        subscriptionStatus: "active",
        guestGraceEndsAt: "__FieldValue.delete__",
      }),
    );
  });

  it("a status houses don't know leaves the houses alone and is recorded on the operator", async () => {
    const txUpdate = operatorTx();
    wire();
    deliver("customer.subscription.updated", { status: "incomplete" });
    stripeNow({ status: "incomplete" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).not.toHaveBeenCalled();
    expect(operatorStatusWrite(txUpdate)).toMatchObject({
      "subscriptionMetadata.status": "incomplete",
    });
  });

  it("a failed Stripe read fails the event, so Stripe redelivers it", async () => {
    operatorTx();
    const markerSet = jest.fn().mockResolvedValue(undefined);
    wire({ markerSet });
    deliver("customer.subscription.updated", { status: "active" });
    mockSubscriptionsRetrieve.mockRejectedValue(new Error("stripe unavailable"));
    const res = makeRes();

    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(markerSet).toHaveBeenCalledWith({ status: "failed" }, { merge: true });
  });

  it.each([
    "customer.subscription.updated",
    "customer.subscription.created",
    "customer.subscription.deleted",
  ])("%s for a subscription Regroup has no record of changes nothing", async (type) => {
    wireCollection({});
    deliver(type, { status: "canceled", metadata: {} });
    const res = makeRes();

    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockSubscriptionsRetrieve).not.toHaveBeenCalled();
    expect(mockBatchCommit).not.toHaveBeenCalled();
    expect(mockMessagingSend).not.toHaveBeenCalled();
    expect(mockDocSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: "done" }),
      { merge: true },
    );
  });

  it("customer.subscription.deleted cancels the operator's record and pushes to the operator", async () => {
    const txUpdate = operatorTx();
    wire({ tokens: ["tok_operator"] });
    deliver("customer.subscription.deleted", {
      status: "canceled",
      canceled_at: JAN_1,
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(operatorStatusWrite(txUpdate)).toMatchObject({
      "subscriptionMetadata.status": "canceled",
    });
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "tok_operator",
        notification: expect.objectContaining({ title: "Subscription Canceled" }),
      }),
    );
  });
});

// ===========================================================================
// Invoice events apply Stripe's current state
//
// Grace runs 7 days from the failed invoice's finalized_at, which a retry or a
// late delivery can't move. A failure Stripe has since resolved changes nothing.
// ===========================================================================

describe("invoice events apply Stripe's current state", () => {
  const operatorUid = "uid_invoice";
  const houseId = "house_invoice";
  const JAN_1 = 1767225600;
  const JAN_8 = "2026-01-08T00:00:00.000Z";

  const operatorTx = () => {
    const txUpdate = jest.fn();
    mockRunTransaction.mockImplementation(async (fn: (txn: any) => any) =>
      fn({
        get: jest.fn().mockImplementation(async (ref: any) =>
          ref?.isOperatorDoc
            ? ref.get()
            : { exists: false, get: () => undefined, data: () => undefined },
        ),
        set: jest.fn(),
        update: txUpdate,
      }),
    );
    return txUpdate;
  };

  const operatorStatusWrite = (txUpdate: jest.Mock) =>
    txUpdate.mock.calls
      .map((c) => c[1])
      .find((u) => u && "subscriptionMetadata.status" in u);

  const deliverInvoice = (type: string, fields: Record<string, unknown> = {}) =>
    mockConstructEvent.mockReturnValue({
      id: `evt_invoice_${type}`,
      type,
      account: undefined,
      data: {
        object: {
          id: "in_invoice_1",
          created: JAN_1 - 60,
          status_transitions: { finalized_at: JAN_1 },
          attempt_count: 1,
          next_payment_attempt: null,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: "sub_b8" },
          },
          lines: { data: [] },
          ...fields,
        },
      },
    });

  const stripeNow = (fields: Record<string, unknown>) =>
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      items: { data: [] },
      metadata: { userId: operatorUid },
      ...fields,
    });

  const wire = (
    opts: { houseData?: Record<string, unknown>; tokens?: string[]; markerSet?: jest.Mock } = {},
  ) => {
    const houseRef = { update: jest.fn(), set: jest.fn() };
    const subDocRef = { update: jest.fn().mockResolvedValue(undefined), set: jest.fn() };
    mockCollectionFn.mockImplementation(
      wireHousesForOperator(
        operatorUid,
        houseId,
        houseRef,
        opts.houseData ?? createdHouse(operatorUid),
        { subscriptionId: "sub_b8" },
        { subDocRef, operatorTokens: opts.tokens, markerSet: opts.markerSet },
      ),
    );
    return { houseRef, subDocRef };
  };

  it("a first failure starts grace 7 days from the invoice's finalized_at", async () => {
    const txUpdate = operatorTx();
    const { houseRef } = wire();
    deliverInvoice("invoice.payment_failed");
    stripeNow({ status: "past_due" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 }),
    );
    expect(operatorStatusWrite(txUpdate)).toMatchObject({
      "subscriptionMetadata.status": "past_due",
    });
  });

  it("a retry of the same invoice keeps the deadline", async () => {
    operatorTx();
    const { houseRef } = wire({
      houseData: { ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 },
    });
    deliverInvoice("invoice.payment_failed", { attempt_count: 2 });
    stripeNow({ status: "past_due" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ guestGraceEndsAt: JAN_8 }),
    );
  });

  it("a failure Stripe has since resolved changes nothing", async () => {
    const txUpdate = operatorTx();
    const { subDocRef } = wire({ tokens: ["tok_operator"] });
    deliverInvoice("invoice.payment_failed");
    stripeNow({ status: "active" });
    const res = makeRes();

    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(subDocRef.update).not.toHaveBeenCalled();
    expect(mockBatchUpdate).not.toHaveBeenCalled();
    expect(operatorStatusWrite(txUpdate)).toBeUndefined();
    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  it("unpaid writes the status and ends grace", async () => {
    operatorTx();
    const { houseRef } = wire();
    deliverInvoice("invoice.payment_failed", { attempt_count: 1 });
    stripeNow({ status: "unpaid" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "unpaid", guestGraceEndsAt: "__FieldValue.delete__" }),
    );
  });

  it("a success while Stripe still says past due keeps the houses in grace", async () => {
    operatorTx();
    const { houseRef } = wire({
      houseData: { ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 },
    });
    deliverInvoice("invoice.payment_succeeded");
    stripeNow({ status: "past_due" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "past_due" }),
    );
    expect(mockBatchUpdate.mock.calls[0][1]).not.toHaveProperty("guestGraceEndsAt");
  });

  it("a success Stripe confirms ends grace", async () => {
    const txUpdate = operatorTx();
    const { houseRef } = wire({
      houseData: { ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 },
    });
    deliverInvoice("invoice.payment_succeeded");
    stripeNow({ status: "active" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "active", guestGraceEndsAt: "__FieldValue.delete__" }),
    );
    expect(operatorStatusWrite(txUpdate)).toMatchObject({ "subscriptionMetadata.status": "active" });
  });

  it("a failed Stripe read on a success fails the event, so Stripe redelivers it", async () => {
    operatorTx();
    const markerSet = jest.fn().mockResolvedValue(undefined);
    wire({ markerSet });
    deliverInvoice("invoice.payment_succeeded");
    mockSubscriptionsRetrieve.mockRejectedValue(new Error("stripe unavailable"));
    const res = makeRes();

    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(markerSet).toHaveBeenCalledWith({ status: "failed" }, { merge: true });
  });

  it("the updated and the failed event for one invoice leave one deadline", async () => {
    operatorTx();
    wire();
    mockConstructEvent.mockReturnValue({
      id: "evt_invoice_updated_first",
      type: "customer.subscription.updated",
      account: undefined,
      data: { object: { id: "sub_b8", status: "past_due", items: { data: [] }, metadata: { userId: operatorUid } } },
    });
    stripeNow({
      status: "past_due",
      latest_invoice: { id: "in_invoice_1", status: "open", status_transitions: { finalized_at: JAN_1 }, created: JAN_1 - 60 },
    });
    await (stripeWebhook as any)(makeReq(), makeRes());
    const fromUpdated = mockBatchUpdate.mock.calls[0][1].guestGraceEndsAt;

    mockBatchUpdate.mockClear();
    const { houseRef } = wire({
      houseData: { ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: fromUpdated },
    });
    deliverInvoice("invoice.payment_failed");
    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(fromUpdated).toBe(JAN_8);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ guestGraceEndsAt: JAN_8 }),
    );
  });

  it("the failure push goes to the operator", async () => {
    operatorTx();
    wire({ tokens: ["tok_operator"] });
    deliverInvoice("invoice.payment_failed");
    stripeNow({ status: "past_due" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "tok_operator",
        notification: expect.objectContaining({ title: "Subscription Payment Failed" }),
      }),
    );
  });
});

// ===========================================================================
// Trial-ending and payment-confirmation notices, and launch cancellations
// ===========================================================================

describe("subscription notices reach the operator", () => {
  const operatorUid = "uid_notice";
  const houseId = "house_notice";

  const wire = (tokens: string[] = ["tok_operator"]) => {
    const houseRef = { update: jest.fn(), set: jest.fn() };
    mockCollectionFn.mockImplementation(
      wireHousesForOperator(
        operatorUid,
        houseId,
        houseRef,
        createdHouse(operatorUid),
        { subscriptionId: "sub_b8" },
        { operatorTokens: tokens },
      ),
    );
    return houseRef;
  };

  const pushed = (title: string, body?: string) =>
    expect(mockMessagingSend).toHaveBeenCalledWith(
      expect.objectContaining({
        token: "tok_operator",
        notification: expect.objectContaining(body ? { title, body } : { title }),
      }),
    );

  it("trial_will_end tells the operator when the trial ends", async () => {
    wire();
    mockConstructEvent.mockReturnValue({
      id: "evt_notice_trial",
      type: "customer.subscription.trial_will_end",
      account: undefined,
      data: { object: { id: "sub_b8", trial_end: 1767225600, metadata: { userId: operatorUid } } },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockMessagingSend).toHaveBeenCalledTimes(1);
    pushed(
      "Your free trial ends soon",
      "Your Regroup free trial ends on January 1. Your card will be charged then unless you cancel.",
    );
  });

  it("invoice.payment_action_required asks the operator to confirm the payment", async () => {
    wire();
    mockConstructEvent.mockReturnValue({
      id: "evt_notice_action",
      type: "invoice.payment_action_required",
      account: undefined,
      data: {
        object: {
          id: "in_notice",
          parent: { type: "subscription_details", subscription_details: { subscription: "sub_b8" } },
        },
      },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockMessagingSend).toHaveBeenCalledTimes(1);
    pushed(
      "Confirm your payment",
      "Your bank needs you to confirm your Regroup payment. Open billing in Regroup to finish it.",
    );
  });

  it.each([
    [
      "customer.subscription.trial_will_end",
      { id: "sub_b8", trial_end: 1767225600, metadata: { userId: operatorUid } },
    ],
    [
      "invoice.payment_action_required",
      {
        id: "in_notice",
        parent: { type: "subscription_details", subscription_details: { subscription: "sub_b8" } },
      },
    ],
  ])("a tap on the %s notice opens web billing, naming no house", async (type, object) => {
    wire();
    mockConstructEvent.mockReturnValue({ id: `evt_notice_tap_${type}`, type, account: undefined, data: { object } });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockMessagingSend).toHaveBeenCalledTimes(1);
    // Exactly the tap target (no house) plus the notifee payload, whose own
    // data carries the same target for a tap in the Android foreground.
    const sent = mockMessagingSend.mock.calls[0][0];
    expect(sent).toEqual(
      expect.objectContaining({
        token: "tok_operator",
        data: { screen: "webBilling", notifee: expect.any(String) },
      }),
    );
    expect(JSON.parse(sent.data.notifee).data).toEqual({ screen: "webBilling" });
  });

  it.each([
    [
      "customer.subscription.trial_will_end",
      { id: "sub_other", trial_end: 1767225600, metadata: {} },
    ],
    [
      "invoice.payment_action_required",
      {
        id: "in_other",
        parent: { type: "subscription_details", subscription_details: { subscription: "sub_other" } },
      },
    ],
  ])("%s for a subscription Regroup has no record of sends nothing", async (type, object) => {
    wireCollection({});
    mockConstructEvent.mockReturnValue({ id: `evt_notice_none_${type}`, type, account: undefined, data: { object } });
    const res = makeRes();

    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockMessagingSend).not.toHaveBeenCalled();
    expect(mockSubscriptionsRetrieve).not.toHaveBeenCalled();
  });

  it("a launch cancellation cancels everywhere but sends no push", async () => {
    const houseRef = wire();
    mockConstructEvent.mockReturnValue({
      id: "evt_notice_launch_cancel",
      type: "customer.subscription.deleted",
      account: undefined,
      data: {
        object: {
          id: "sub_b8",
          status: "canceled",
          canceled_at: 1767225600,
          items: { data: [] },
          metadata: { userId: operatorUid, regroup_launch_cancel: "true" },
        },
      },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "canceled" }),
    );
    expect(mockMessagingSend).not.toHaveBeenCalled();
  });

  it("any other cancellation still tells the operator", async () => {
    wire();
    mockConstructEvent.mockReturnValue({
      id: "evt_notice_cancel",
      type: "customer.subscription.deleted",
      account: undefined,
      data: {
        object: {
          id: "sub_b8",
          status: "canceled",
          canceled_at: 1767225600,
          items: { data: [] },
          metadata: { userId: operatorUid },
        },
      },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    pushed("Subscription Canceled");
  });
});

// ===========================================================================
// Grace stays tied to the unpaid invoice; cancellation ends it
// ===========================================================================

describe("grace stays tied to the unpaid invoice, and ends when Stripe gives up", () => {
  const operatorUid = "uid_grace";
  const houseId = "house_grace";
  const JAN_1 = 1767225600;
  const JAN_8 = "2026-01-08T00:00:00.000Z";

  const wire = (houseData: Record<string, unknown> = createdHouse(operatorUid), tokens: string[] = []) => {
    const houseRef = { update: jest.fn(), set: jest.fn() };
    const subDocRef = { update: jest.fn().mockResolvedValue(undefined), set: jest.fn() };
    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, houseId, houseRef, houseData, { subscriptionId: "sub_b8" }, {
        subDocRef,
        operatorTokens: tokens,
      }),
    );
    return { houseRef, subDocRef };
  };

  const stripeNow = (fields: Record<string, unknown>) =>
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      items: { data: [] },
      metadata: { userId: operatorUid },
      ...fields,
    });

  const event = (type: string, object: Record<string, unknown>) =>
    mockConstructEvent.mockReturnValue({ id: `evt_grace_${type}`, type, account: undefined, data: { object } });

  const failedInvoice = {
    id: "in_grace_a",
    created: JAN_1 - 60,
    status_transitions: { finalized_at: JAN_1 },
    attempt_count: 1,
    next_payment_attempt: null,
    parent: { type: "subscription_details", subscription_details: { subscription: "sub_b8" } },
    lines: { data: [] },
  };

  it("a failure for an invoice since paid changes nothing, though a later one keeps the subscription past due", async () => {
    const { houseRef, subDocRef } = wire(
      { ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: "2026-02-08T00:00:00.000Z" },
      ["tok_operator"],
    );
    event("invoice.payment_failed", failedInvoice);
    stripeNow({ status: "past_due" });
    mockInvoicesRetrieve.mockResolvedValue({ id: "in_grace_a", status: "paid" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockInvoicesRetrieve).toHaveBeenCalledWith("in_grace_a");
    expect(mockBatchUpdate).not.toHaveBeenCalled();
    expect(subDocRef.update).not.toHaveBeenCalled();
    expect(mockMessagingSend).not.toHaveBeenCalled();
    expect(houseRef.update).not.toHaveBeenCalled();
  });

  it("a renewal still in draft doesn't move grace", async () => {
    const { houseRef } = wire({ ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 });
    event("customer.subscription.updated", { id: "sub_b8", status: "past_due", items: { data: [] }, metadata: { userId: operatorUid } });
    stripeNow({
      status: "past_due",
      latest_invoice: { id: "in_grace_b", status: "draft", status_transitions: { finalized_at: null }, created: JAN_1 + 30 * 86400 },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(houseRef, expect.objectContaining({ subscriptionStatus: "past_due" }));
    expect(mockBatchUpdate.mock.calls[0][1]).not.toHaveProperty("guestGraceEndsAt");
  });

  it("a cancellation ends grace on every house", async () => {
    const { houseRef } = wire({ ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 });
    event("customer.subscription.deleted", {
      id: "sub_b8",
      status: "canceled",
      canceled_at: JAN_1,
      items: { data: [] },
      metadata: { userId: operatorUid },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "canceled", guestGraceEndsAt: "__FieldValue.delete__" }),
    );
  });

  it("unpaid ends grace on every house", async () => {
    const { houseRef } = wire({ ...createdHouse(operatorUid), subscriptionStatus: "past_due", guestGraceEndsAt: JAN_8 });
    event("invoice.payment_failed", failedInvoice);
    stripeNow({ status: "unpaid" });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "unpaid", guestGraceEndsAt: "__FieldValue.delete__" }),
    );
  });

  it("a trial already set to cancel gets no 'you will be charged' notice", async () => {
    wire(createdHouse(operatorUid), ["tok_operator"]);
    event("customer.subscription.trial_will_end", {
      id: "sub_b8",
      trial_end: JAN_1,
      cancel_at_period_end: true,
      metadata: { userId: operatorUid },
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockMessagingSend).not.toHaveBeenCalled();
  });
});

describe("B8 — house.subscriptionStatus propagation", () => {
  it("invoice.payment_succeeded sets house subscriptionStatus to active", async () => {
    const operatorUid = "uid_b8_1";
    const houseId = "house_b8_1";
    const houseRef = { update: jest.fn(), set: jest.fn() };

    // resolveOperatorUid fast path: userId in Stripe subscription metadata
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      status: "active",
      metadata: { userId: operatorUid },
    });

    mockConstructEvent.mockReturnValue({
      id: "evt_b8_invoice_ok",
      type: "invoice.payment_succeeded",
      account: undefined,
      data: {
        object: {
          id: "in_b8_1",
          attempt_count: 1,
          next_payment_attempt: null,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: "sub_b8" },
          },
          lines: {
            data: [
              { period: { end: Math.floor(Date.now() / 1000) + 2592000 } },
            ],
          },
        },
      },
    });

    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, houseId, houseRef),
    );

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "active" }),
    );
  });

  it("a legacy house with the operator uid in adminIds is still updated", async () => {
    const operatorUid = "uid_b8_legacy";
    const houseId = "house_b8_legacy";
    const houseRef = { update: jest.fn(), set: jest.fn() };

    // resolveOperatorUid fast path: userId in Stripe subscription metadata
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      status: "active",
      metadata: { userId: operatorUid },
    });

    mockConstructEvent.mockReturnValue({
      id: "evt_b8_invoice_legacy",
      type: "invoice.payment_succeeded",
      account: undefined,
      data: {
        object: {
          id: "in_b8_1",
          attempt_count: 1,
          next_payment_attempt: null,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: "sub_b8" },
          },
          lines: {
            data: [
              { period: { end: Math.floor(Date.now() / 1000) + 2592000 } },
            ],
          },
        },
      },
    });

    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, houseId, houseRef, {
        subscriptionStatus: "active",
        adminIds: [operatorUid],
      }),
    );

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "active" }),
    );
  });

  it("customer.subscription.deleted sets house subscriptionStatus to canceled", async () => {
    const operatorUid = "uid_b8_2";
    const houseId = "house_b8_2";
    const houseRef = { update: jest.fn(), set: jest.fn() };

    // subscription object carries userId in metadata — resolveOperatorUid fast path
    mockConstructEvent.mockReturnValue({
      id: "evt_b8_sub_deleted",
      type: "customer.subscription.deleted",
      account: undefined,
      data: {
        object: {
          id: "sub_b8",
          canceled_at: Math.floor(Date.now() / 1000) - 100,
          status: "canceled",
          items: { data: [] },
          metadata: { userId: operatorUid },
        },
      },
    });

    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, houseId, houseRef),
    );

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "canceled" }),
    );
  });

  it("customer.subscription.updated (past_due) sets house subscriptionStatus to past_due", async () => {
    const operatorUid = "uid_b8_3";
    const houseId = "house_b8_3";
    const houseRef = { update: jest.fn(), set: jest.fn() };

    mockConstructEvent.mockReturnValue({
      id: "evt_b8_sub_past_due",
      type: "customer.subscription.updated",
      account: undefined,
      data: {
        object: {
          id: "sub_b8",
          status: "past_due",
          billing_cycle_anchor: Math.floor(Date.now() / 1000) + 2592000,
          items: { data: [{ price: { id: "price_b8" } }] },
          metadata: { guestCount: "3", userId: operatorUid },
        },
      },
    });

    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, houseId, houseRef),
    );

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({ subscriptionStatus: "past_due" }),
    );
  });

  it("invoice.payment_failed sets house subscriptionStatus to past_due with guestGraceEndsAt", async () => {
    const operatorUid = "uid_b8_4";
    const houseId = "house_b8_4";
    const houseRef = { update: jest.fn(), set: jest.fn() };

    mockConstructEvent.mockReturnValue({
      id: "evt_b8_invoice_failed",
      type: "invoice.payment_failed",
      account: undefined,
      data: {
        object: {
          id: "in_b8_failed",
          // Every Stripe invoice has these; grace runs from finalized_at.
          created: Math.floor(Date.now() / 1000) - 60,
          status_transitions: { finalized_at: Math.floor(Date.now() / 1000) },
          attempt_count: 1,
          next_payment_attempt: Math.floor(Date.now() / 1000) + 86400,
          parent: {
            type: "subscription_details",
            subscription_details: { subscription: "sub_b8" },
          },
          lines: { data: [] },
        },
      },
    });

    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      status: "past_due",
      metadata: {},
      items: { data: [] },
    });
    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, houseId, houseRef),
    );

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchCommit).toHaveBeenCalledTimes(1);
    expect(mockBatchUpdate).toHaveBeenCalledWith(
      houseRef,
      expect.objectContaining({
        subscriptionStatus: "past_due",
        guestGraceEndsAt: expect.any(String),
      }),
    );
  });

  it("an event for a subscription the operator has since replaced leaves the houses alone", async () => {
    const operatorUid = "uid_b8_stale";
    const houseRef = { update: jest.fn(), set: jest.fn() };

    mockConstructEvent.mockReturnValue({
      id: "evt_b8_stale_deleted",
      type: "customer.subscription.deleted",
      account: undefined,
      data: {
        object: {
          id: "sub_old",
          canceled_at: Math.floor(Date.now() / 1000) - 100,
          status: "canceled",
          items: { data: [] },
          metadata: { userId: operatorUid },
        },
      },
    });

    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, "house_b8_stale", houseRef, undefined, {
        subscriptionId: "sub_current",
      }),
    );

    await (stripeWebhook as any)(makeReq(), makeRes());

    expect(mockBatchCommit).not.toHaveBeenCalled();
  });

  it("customer.subscription.updated moves the operator to the tier Stripe now has", async () => {
    const operatorUid = "uid_b8_tier";
    const houseRef = { update: jest.fn(), set: jest.fn() };
    process.env.STRIPE_PRICE_TRAD_PROFESSIONAL = "price_b8_pro";
    const operatorMeta = {
      subscriptionId: "sub_b8",
      subscriptionItemId: "si_b8",
      houseType: "traditional",
      tier: "starter",
    };
    const txUpdate = jest.fn();
    mockRunTransaction.mockImplementation(async (fn: (txn: any) => any) =>
      fn({
        // The event claim reads its own doc and must find nothing.
        get: jest.fn().mockImplementation(async (ref: any) =>
          ref?.isOperatorDoc
            ? ref.get()
            : { exists: false, get: () => undefined, data: () => undefined },
        ),
        set: jest.fn(),
        update: txUpdate,
      }),
    );
    mockSubscriptionsRetrieve.mockResolvedValue({
      id: "sub_b8",
      metadata: { userId: operatorUid },
      items: { data: [{ id: "si_b8", price: { id: "price_b8_pro" } }] },
    });
    mockConstructEvent.mockReturnValue({
      id: "evt_b8_tier",
      type: "customer.subscription.updated",
      account: undefined,
      data: {
        object: {
          id: "sub_b8",
          status: "active",
          billing_cycle_anchor: Math.floor(Date.now() / 1000),
          items: { data: [{ id: "si_b8", price: { id: "price_b8_pro" } }] },
          metadata: { userId: operatorUid },
        },
      },
    });
    mockCollectionFn.mockImplementation(
      wireHousesForOperator(operatorUid, "house_b8_tier", houseRef, undefined, operatorMeta),
    );

    try {
      await (stripeWebhook as any)(makeReq(), makeRes());
    } finally {
      delete process.env.STRIPE_PRICE_TRAD_PROFESSIONAL;
    }

    expect(mockSubscriptionsRetrieve).toHaveBeenCalledWith("sub_b8");
    expect(txUpdate).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        "subscriptionMetadata.tier": "professional",
        "subscriptionMetadata.maxResidents": 20,
      }),
    );
  });

  it("skips batch commit when operator has no houses in Firestore", async () => {
    const operatorUid = "uid_b8_no_houses";

    mockConstructEvent.mockReturnValue({
      id: "evt_b8_no_houses",
      type: "customer.subscription.deleted",
      account: undefined,
      data: {
        object: {
          id: "sub_b8_nh",
          canceled_at: Math.floor(Date.now() / 1000) - 100,
          status: "canceled",
          items: { data: [] },
          metadata: { userId: operatorUid },
        },
      },
    });

    // subscriptions returns a doc, but houses queries both return empty
    mockCollectionFn.mockImplementation((col: string) => {
      if (col === "subscriptions") {
        return {
          where: jest.fn().mockReturnValue({
            limit: jest.fn().mockReturnValue({
              get: jest.fn().mockResolvedValue({
                empty: false,
                docs: [
                  {
                    id: "subDoc_nh",
                    data: () => ({
                      houseId: "house_gone",
                      userId: operatorUid,
                    }),
                    ref: {
                      update: jest.fn().mockResolvedValue(undefined),
                      set: jest.fn(),
                    },
                  },
                ],
              }),
            }),
          }),
          doc: jest
            .fn()
            .mockReturnValue({ get: mockDocGet, update: mockDocUpdate }),
        };
      }
      // houses returns empty for both adminIds and adminId queries
      return {
        where: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          where: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
          limit: jest.fn().mockReturnValue({
            get: jest.fn().mockResolvedValue({ empty: true, docs: [] }),
          }),
        }),
        doc: jest.fn().mockReturnValue({
          get: jest.fn().mockResolvedValue({ exists: false }),
          update: jest.fn(),
        }),
      };
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    // updateHouseSubscriptionStatus returns early — batch.commit must NOT be called
    expect(mockBatchCommit).not.toHaveBeenCalled();
  });
});

// ===========================================================================
// Candidate loop + mode gate
//
// Two invariants nothing else in this suite pins: that EVERY configured signing
// secret is tried, and that a VERIFIED event whose Stripe mode disagrees with this
// deployment is rejected.
//
// Both need a secret-AWARE constructEvent mock. Simulating rejection by throwing
// for every secret at once cannot distinguish a handler that checks the secret
// from one that ignores it, and cannot exercise the loop past its first candidate.
// ===========================================================================

/**
 * A constructEvent implementation that behaves differently per signing secret.
 * `byValue` maps a secret VALUE to either an event to return or an Error to throw;
 * an unlisted secret throws the generic Stripe signature error.
 */
const constructEventBySecret = (
  byValue: Record<string, Error | Record<string, unknown>>,
) =>
  mockConstructEvent.mockImplementation(
    (_body: any, _sig: any, secret: string) => {
      const outcome = byValue[secret];
      if (outcome === undefined) {
        throw new Error(
          "No signatures found matching the expected signature for payload",
        );
      }
      if (outcome instanceof Error) {
        throw outcome;
      }
      return outcome;
    },
  );

/** Secret values constructEvent was offered, in the order it was offered them. */
const secretsTried = () =>
  mockConstructEvent.mock.calls.map((c: any[]) => c[2]);

const testModeEvent = (overrides: Record<string, unknown> = {}) => ({
  id: "evt_mode_test",
  type: "payment_intent.succeeded",
  account: undefined,
  livemode: false,
  data: { object: { id: "pi_1", metadata: {} } },
  ...overrides,
});

describe("stripeWebhook — candidate loop", () => {
  it("tries every configured secret rather than stopping at the first failure", async () => {
    // Test-mode deployment, so the order is [test secret, live secret]. The test
    // secret fails; the live secret is still offered.
    constructEventBySecret({
      whsec_test_fake: new Error("Timestamp outside the tolerance zone"),
      whsec_fake: testModeEvent({ livemode: true }),
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    // A single-candidate handler calls constructEvent once and never reaches the
    // second secret. This is the assertion that fails on that revert.
    expect(secretsTried()).toEqual(["whsec_test_fake", "whsec_fake"]);
    expect(mockConstructEvent).toHaveBeenCalledTimes(2);
  });

  it("rejects with 400 when no candidate verifies, having tried them all", async () => {
    constructEventBySecret({}); // every secret throws the generic error

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(secretsTried()).toEqual(["whsec_test_fake", "whsec_fake"]);
    expect(res.status).toHaveBeenCalledWith(400);
    // Nothing downstream ran: no idempotency write, no document mutation.
    expect(mockRunTransaction).not.toHaveBeenCalled();
    expect(mockDocUpdate).not.toHaveBeenCalled();
  });

  it("rejects a WRONG secret while accepting the right one", async () => {
    // Only the live secret verifies. On a test-mode deployment that is the wrong
    // secret, so this must be refused — proving the handler does not treat any
    // secret as good enough. This needs a secret-AWARE constructEvent mock: one
    // that returns a valid event for any secret cannot tell these cases apart.
    constructEventBySecret({ whsec_fake: testModeEvent({ livemode: true }) });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it("preserves the FIRST candidate's error, not only the last", async () => {
    // A replay ("Timestamp outside the tolerance zone") on candidate 1 is the
    // diagnostic failure; candidate 2's generic message is noise. Overwriting one
    // variable per iteration reported only the latter.
    constructEventBySecret({
      whsec_test_fake: new Error("Timestamp outside the tolerance zone"),
    });

    await (stripeWebhook as any)(makeReq(), makeRes());

    const warn = (logger.warn as jest.Mock).mock.calls.find((c) =>
      String(c[0]).includes("rejected (signature)"),
    );
    expect(warn).toBeDefined();
    expect(warn![1].errors[0]).toContain("Timestamp outside");
    expect(warn![1].errors[1]).toContain("No signatures found");
  });

  it("binds both platform signing secrets, so the candidate list cannot collapse", () => {
    // Asserted on the real options object. Dropping STRIPE_TEST_WEBHOOK_SECRET
    // here leaves one candidate in production; every other test in this file
    // would still pass.
    const platformOpts = recordedOnRequestOptions().find((o) =>
      (o.secrets ?? []).includes("STRIPE_WEBHOOK_SECRET"),
    );
    expect(platformOpts).toBeDefined();
    expect(platformOpts!.secrets).toEqual(
      expect.arrayContaining([
        "STRIPE_SECRET_KEY",
        "STRIPE_WEBHOOK_SECRET",
        "STRIPE_TEST_WEBHOOK_SECRET",
      ]),
    );
  });
});

describe("stripeWebhook — mode gate", () => {
  // The regression this guards. Both mode secrets are bound to the live function,
  // so without a post-verification mode check a test-mode-signed event verifies
  // and is processed against production data — and the handlers resolve their
  // target from event METADATA, not a Stripe lookup, so a payment_intent event
  // decrements a real guest's rentOwed. Resolving a single secret from the
  // deployment's own mode answers 400 here; so must this.
  it("rejects a verified TEST-mode event on a LIVE deployment", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({ whsec_fake: testModeEvent({ livemode: false }) });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    // Verification happened, so this is the mode gate and not a signature failure.
    expect(mockConstructEvent).toHaveBeenCalled();
    // Nothing was written: no idempotency marker, no guest/payment mutation.
    expect(mockRunTransaction).not.toHaveBeenCalled();
    expect(mockDocUpdate).not.toHaveBeenCalled();
    expect(mockDocSet).not.toHaveBeenCalled();
  });

  it("rejects an event claiming livemode:true that was signed with the TEST secret", async () => {
    // The other half of the gate. Matching the event's mode against the
    // deployment alone is not enough: an attacker holding the low-value test
    // signing secret would simply set livemode:true.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({
      whsec_test_fake: testModeEvent({ livemode: true }),
    });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it("rejects a verified LIVE-mode event on a TEST deployment", async () => {
    // Symmetric: a test deployment must not act on production events either.
    constructEventBySecret({ whsec_fake: testModeEvent({ livemode: true }) });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it("treats a payload with no livemode field as test-mode", async () => {
    // Never coerce a missing field into satisfying a live deployment.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    const noLivemode = testModeEvent();
    delete (noLivemode as any).livemode;
    constructEventBySecret({ whsec_fake: noLivemode });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("accepts a LIVE event on a LIVE deployment signed with the live secret", async () => {
    // The gate must not reject the one combination that is correct.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({
      whsec_fake: {
        id: "evt_live_ok",
        type: "some.unhandled.event",
        account: undefined,
        livemode: true,
        data: { object: {} },
      },
    });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("ignores STRIPE_WEBHOOK_MODE when deciding what it may act on", async () => {
    // End-to-end form of the unit test in util/stripeWebhookSecrets.test.ts. The
    // override may reorder candidates; it must not widen what a live deployment
    // acts on. If the guard consulted it, this test-mode event would be accepted.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    process.env.STRIPE_WEBHOOK_MODE = "test";
    constructEventBySecret({ whsec_test_fake: testModeEvent({ livemode: false }) });

    const res = makeRes();
    try {
      await (stripeWebhook as any)(makeReq(), res);
    } finally {
      delete process.env.STRIPE_WEBHOOK_MODE;
    }

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it("still accepts a live event on a live deployment under that override", async () => {
    // The complement: ignoring the override must not break the correct case.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    process.env.STRIPE_WEBHOOK_MODE = "test";
    constructEventBySecret({
      whsec_fake: {
        id: "evt_live_override",
        type: "some.unhandled.event",
        account: undefined,
        livemode: true,
        data: { object: {} },
      },
    });

    const res = makeRes();
    try {
      await (stripeWebhook as any)(makeReq(), res);
    } finally {
      delete process.env.STRIPE_WEBHOOK_MODE;
    }

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("never names a secret, a mode, or a variable in the rejection body", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({ whsec_fake: testModeEvent({ livemode: false }) });

    const res = makeRes();
    await (stripeWebhook as any)(makeReq(), res);

    const body = String((res.send as jest.Mock).mock.calls[0][0]);
    expect(body).not.toContain("STRIPE_");
    expect(body).not.toContain("whsec");
    expect(body).not.toContain("livemode");
  });
});

// ===========================================================================
// handleStripeConnectWebhook — the same rewrite landed here and had none of the
// coverage above. STRIPE_CONNECT_TEST_WEBHOOK_SECRET was not set by any handler
// test before this file's beforeEach was fixed.
// ===========================================================================

describe("handleStripeConnectWebhook — candidate loop and mode gate", () => {
  const connectEvent = (overrides: Record<string, unknown> = {}) => ({
    id: "evt_connect_mode",
    type: "some.unhandled.connect.event",
    account: "acct_1",
    livemode: false,
    data: { object: {} },
    ...overrides,
  });

  it("tries every configured Connect secret rather than stopping at the first", async () => {
    constructEventBySecret({
      whsec_connect_test_fake: new Error(
        "Timestamp outside the tolerance zone",
      ),
      whsec_connect_fake: connectEvent({ livemode: true }),
    });

    await (handleStripeConnectWebhook as any)(makeReq(), makeRes());

    expect(secretsTried()).toEqual([
      "whsec_connect_test_fake",
      "whsec_connect_fake",
    ]);
  });

  it("rejects with 400 when no Connect candidate verifies", async () => {
    constructEventBySecret({});

    const res = makeRes();
    await (handleStripeConnectWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it("rejects a verified TEST-mode Connect event on a LIVE deployment", async () => {
    // account.application.deauthorized is reachable this way, which would
    // disconnect a real house's Stripe account from a test-mode event.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({
      whsec_connect_fake: connectEvent({
        type: "account.application.deauthorized",
        livemode: false,
      }),
    });

    const res = makeRes();
    await (handleStripeConnectWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockConstructEvent).toHaveBeenCalled();
    expect(mockRunTransaction).not.toHaveBeenCalled();
    expect(mockDocUpdate).not.toHaveBeenCalled();
  });

  it("rejects a Connect event claiming livemode:true signed with the TEST secret", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({
      whsec_connect_test_fake: connectEvent({ livemode: true }),
    });

    const res = makeRes();
    await (handleStripeConnectWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it("accepts a LIVE Connect event on a LIVE deployment", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({
      whsec_connect_fake: connectEvent({ livemode: true }),
    });

    const res = makeRes();
    await (handleStripeConnectWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(200);
  });

  it("returns 500 when neither Connect secret is configured", async () => {
    delete process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
    delete process.env.STRIPE_CONNECT_TEST_WEBHOOK_SECRET;

    const res = makeRes();
    await (handleStripeConnectWebhook as any)(makeReq(), res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(mockConstructEvent).not.toHaveBeenCalled();
    expect(res.send).toHaveBeenCalledWith(
      expect.not.stringContaining("STRIPE_"),
    );
  });

  it("binds both Connect signing secrets", () => {
    const connectOpts = recordedOnRequestOptions().find((o) =>
      (o.secrets ?? []).includes("STRIPE_CONNECT_WEBHOOK_SECRET"),
    );
    expect(connectOpts).toBeDefined();
    expect(connectOpts!.secrets).toEqual(
      expect.arrayContaining([
        "STRIPE_SECRET_KEY",
        "STRIPE_CONNECT_WEBHOOK_SECRET",
        "STRIPE_CONNECT_TEST_WEBHOOK_SECRET",
      ]),
    );
  });
});

// ===========================================================================
// Diagnostic log fields
//
// verifiedWith / candidatesTried / the resolved candidate list are the fields an
// operator uses to tell "wrong secret" from "missing secret" from "wrong mode".
// Nothing else asserts them, so deleting any of them — or dropping one back to
// logger.debug, where a default severity>=DEFAULT filter discards it — changes no
// other test.
// ===========================================================================

describe("webhook diagnostics", () => {
  const infoCall = (needle: string) =>
    (logger.info as jest.Mock).mock.calls.find((c) =>
      String(c[0]).includes(needle),
    );
  const warnCall = (needle: string) =>
    (logger.warn as jest.Mock).mock.calls.find((c) =>
      String(c[0]).includes(needle),
    );

  it("names the secret and mode that verified, at INFO", async () => {
    constructEventBySecret({ whsec_test_fake: testModeEvent() });

    await (stripeWebhook as any)(makeReq(), makeRes());

    const call = infoCall("signature verified");
    expect(call).toBeDefined();
    expect(call![1]).toEqual({
      verifiedWith: "STRIPE_TEST_WEBHOOK_SECRET",
      mode: "test",
    });
  });

  it("names the resolved candidates and the deployed mode, at INFO", async () => {
    constructEventBySecret({ whsec_test_fake: testModeEvent() });

    await (stripeWebhook as any)(makeReq(), makeRes());

    const call = infoCall("webhookSecretCandidates");
    expect(call).toBeDefined();
    expect(call![1]).toEqual({
      endpoint: "platform",
      deployedMode: "test",
      candidates: ["STRIPE_TEST_WEBHOOK_SECRET:test", "STRIPE_WEBHOOK_SECRET:live"],
    });
  });

  it("names every candidate tried when none verifies", async () => {
    constructEventBySecret({});

    await (stripeWebhook as any)(makeReq(), makeRes());

    const call = warnCall("rejected (signature)");
    expect(call).toBeDefined();
    expect(call![1].candidatesTried).toEqual([
      "STRIPE_TEST_WEBHOOK_SECRET:test",
      "STRIPE_WEBHOOK_SECRET:live",
    ]);
  });

  it("names both modes and the verifying secret when the mode gate rejects", async () => {
    // Without these fields a 400 from the mode gate is indistinguishable from a
    // 400 for a bad signature, and the response body is identical by design.
    process.env.STRIPE_SECRET_KEY = "sk_live_fake";
    constructEventBySecret({ whsec_fake: testModeEvent({ livemode: false }) });

    await (stripeWebhook as any)(makeReq(), makeRes());

    const call = warnCall("rejected (mode)");
    expect(call).toBeDefined();
    expect(call![1]).toMatchObject({
      eventMode: "test",
      deployedMode: "live",
      verifiedWith: "STRIPE_WEBHOOK_SECRET",
      secretMode: "live",
    });
  });

  it("logs no secret VALUE anywhere, only variable names", async () => {
    // The names are useful to an operator; the values are the credential.
    constructEventBySecret({ whsec_test_fake: testModeEvent() });

    await (stripeWebhook as any)(makeReq(), makeRes());

    const serialized = JSON.stringify([
      ...(logger.info as jest.Mock).mock.calls,
      ...(logger.warn as jest.Mock).mock.calls,
      ...(logger.error as jest.Mock).mock.calls,
    ]);
    expect(serialized).not.toContain("whsec_");
  });

  it("names the Connect secret and mode that verified, at INFO", async () => {
    constructEventBySecret({
      whsec_connect_test_fake: {
        id: "evt_c",
        type: "some.unhandled.connect.event",
        account: "acct_1",
        livemode: false,
        data: { object: {} },
      },
    });

    await (handleStripeConnectWebhook as any)(makeReq(), makeRes());

    const call = infoCall("signature verified");
    expect(call).toBeDefined();
    expect(call![1]).toEqual({
      verifiedWith: "STRIPE_CONNECT_TEST_WEBHOOK_SECRET",
      mode: "test",
    });
  });
});

describe("webhook handlers — public invoker", () => {
  // Stripe calls these URLs unauthenticated. Without `invoker: "public"` in the
  // options, a deploy can leave the Cloud Run service with no allUsers invoker
  // binding, and Stripe gets 403 before the handler runs: handleStripeConnectWebhook
  // answered every delivery with 403 from at least 2026-09-29 to 2026-10-26.
  it.each([
    ["stripeWebhook (deployed as stripeEvents)", "STRIPE_WEBHOOK_SECRET"],
    ["handleStripeConnectWebhook", "STRIPE_CONNECT_WEBHOOK_SECRET"],
  ])("%s declares invoker: public", (_name, secret) => {
    const opts = recordedOnRequestOptions().find((o) =>
      (o.secrets ?? []).includes(secret),
    ) as { invoker?: unknown } | undefined;
    expect(opts).toBeDefined();
    expect(opts!.invoker).toBe("public");
  });
});
