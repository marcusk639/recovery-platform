/**
 * Card donations through the webhook entry point: signature-checked event
 * -> event lock -> handlePaymentIntentSucceeded/Failed -> the treasury
 * overview (onTransactionWrite replayed on every transactions/* write).
 * Firestore is the in-memory fake, so the tests assert on documents.
 */
import type { WriteEvent } from "./fakes/firestoreFake";

let mockClockMs = Date.parse("2026-12-19T12:00:00Z");

jest.mock("firebase-admin", () => {
  const { fieldValue } = require("./fakes/firestoreFake");
  const at = (ms: number) => ({
    toMillis: () => ms,
    toDate: () => new Date(ms),
  });
  return {
    apps: ["mock-app"],
    initializeApp: jest.fn(),
    firestore: Object.assign(jest.fn(), {
      FieldValue: fieldValue,
      Timestamp: {
        fromDate: (date: Date) => at(date.getTime()),
        fromMillis: at,
        now: () => at(mockClockMs),
      },
    }),
  };
});

jest.mock("../utils/firebase", () => {
  const { createFirestoreFake } = require("./fakes/firestoreFake");
  const fake = createFirestoreFake({
    serverTime: () => ({
      toMillis: () => mockClockMs,
      toDate: () => new Date(mockClockMs),
    }),
  });
  return { db: fake.db, messaging: {}, __fake: fake };
});

const mockConstructEvent = jest.fn();
jest.mock("../utils/stripe", () => ({
  stripe: { webhooks: { constructEvent: mockConstructEvent } },
  webhookSecret: "whsec_platform",
  connectWebhookSecret: "whsec_connect",
  stripeLivemode: false,
  NonRetriableError: class NonRetriableError extends Error {},
  TRIAL_PERIOD_DAYS: 7,
  productIdGroup: "prod_group",
  productIdIntergroupA: "prod_a",
  productIdIntergroupB: "prod_b",
}));

jest.mock("firebase-functions", () => ({
  https: { onRequest: (_opts: unknown, handler: unknown) => handler },
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

let mockTrigger: (change: unknown, context: unknown) => Promise<unknown>;
jest.mock("firebase-functions/v1", () =>
  require("./fakes/v1Mock").withRunWith({
  firestore: {
    document: () => ({
      onWrite: (handler: typeof mockTrigger) => (mockTrigger = handler),
    }),
  },
}));

import { stripeWebhook, stripeConnectWebhook } from "../http/stripeWebhook";
import "../triggers/firestore/onTransactionWrite";
import * as logger from "firebase-functions/logger";
import * as functions from "firebase-functions";

const fake = require("../utils/firebase").__fake;
type Handler = (req: unknown, res: unknown) => Promise<void>;

const DONATION = "groups/g1/donations/don_1";
const INCOME = "transactions/stripe_pi_1";
const OVERVIEW = "treasury_overviews/g1";
const LOCK = "processed_stripe_events/evt_1";

function intentEvent(type: string, overrides: Record<string, unknown> = {}) {
  return {
    id: "evt_1",
    type,
    livemode: false,
    data: {
      object: {
        id: "pi_1",
        amount: 2500,
        currency: "usd",
        latest_charge: "ch_1",
        last_payment_error: { message: "declined" },
        metadata: { groupId: "g1", userId: "donor_1", type: "group_donation" },
      },
    },
    ...overrides,
  };
}

let replayed = 0;
async function runTriggers() {
  const events: WriteEvent[] = fake.writes.slice(replayed);
  replayed = fake.writes.length;
  for (const [i, event] of events.entries()) {
    if (!event.path.startsWith("transactions/")) continue;
    const side = (data: unknown) => ({
      exists: data !== null,
      data: () => data,
    });
    await mockTrigger(
      { before: side(event.before), after: side(event.after) },
      { params: { transactionId: "x" }, eventId: `evt_${replayed}_${i}` },
    );
  }
}

/** Delivers `event` to the endpoint; resolves to the HTTP status. */
async function deliver(
  event: object,
  endpoint: Handler = stripeWebhook as never,
) {
  mockConstructEvent.mockReturnValue(event);
  const res: any = { statusCode: 0, body: undefined };
  res.status = (code: number) => ((res.statusCode = code), res);
  res.send = (body: unknown) => ((res.body = body), res);
  await endpoint(
    { rawBody: Buffer.from("{}"), headers: { "stripe-signature": "sig" } },
    res,
  );
  await runTriggers();
  return res.statusCode as number;
}

const balance = () => fake.get(OVERVIEW)?.balance ?? 0;

beforeEach(() => {
  jest.clearAllMocks();
  fake.reset();
  replayed = 0;
  mockClockMs = Date.parse("2026-12-19T12:00:00Z");
  fake.seed(DONATION, {
    userId: "donor_1",
    amount: 2500,
    transactionId: "pi_1",
    status: "pending",
  });
});

describe("webhook — which donation events credit the treasury", () => {
  it("credits a platform event once, however often Stripe delivers it", async () => {
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(fake.paths("transactions/")).toEqual([INCOME]);
    expect(balance()).toBe(25);
    expect(fake.get(LOCK).status).toBe("processed");
  });

  // Stripe marks a Connect event with a top-level `account`; it sends no
  // stripe-account header on webhook deliveries.
  it.each([
    ["the Connect endpoint", stripeConnectWebhook],
    ["the platform endpoint", stripeWebhook],
  ])(
    "does not credit a connected account's event on %s",
    async (_l, endpoint) => {
      const event = intentEvent("payment_intent.succeeded", {
        account: "acct_9",
      });
      expect(await deliver(event, endpoint as never)).toBe(200);
      expect(fake.paths("transactions/")).toEqual([]);
    },
  );

  it("ignores an event from the other Stripe mode", async () => {
    const live = intentEvent("payment_intent.succeeded", { livemode: true });
    expect(await deliver(live)).toBe(200);
    expect(fake.paths("transactions/")).toEqual([]);
    expect(fake.get(DONATION).status).toBe("pending");
    expect(fake.get(LOCK)).toBeUndefined();
  });

  // Only createStripePaymentIntent creates donations, with the cents it
  // charged; anything else is not a donation this server started.
  it("does not credit when no donation record matches the intent", async () => {
    fake.reset();
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(fake.paths("transactions/")).toEqual([]);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it("does not credit when the charged amount differs from the donation's", async () => {
    fake.seed(DONATION, { ...fake.get(DONATION), amount: 1000 });
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(fake.paths("transactions/")).toEqual([]);
    expect(balance()).toBe(0);
    // Rules keep clients off the amount, so this is tampering or a bug.
    expect(logger.error).toHaveBeenCalledWith(
      "Donation intent amount differs from the donation's",
      expect.objectContaining({ groupId: "g1" }),
    );
  });
});

describe("webhook — the event lock", () => {
  it("answers a delivery already processed with 200 and does nothing", async () => {
    fake.seed(LOCK, {
      status: "processed",
      processedAt: { toMillis: () => 0 },
    });
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(fake.paths("transactions/")).toEqual([]);
  });

  // The lock then stays "processing" and a later delivery reprocesses it
  // once it is stale; that must be visible in the logs.
  it("logs an error when it cannot mark the event processed", async () => {
    fake.interceptWrites((path: string, after: any) => {
      if (path === LOCK && after?.status === "processed") {
        throw new Error("UNAVAILABLE");
      }
    });
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(balance()).toBe(25);
    expect(functions.logger.error).toHaveBeenCalledWith(
      expect.stringContaining("Could not mark the event processed"),
    );
  });

  // A 2xx stops Stripe retrying, so an attempt still in flight must not
  // answer 200 for its duplicate.
  it("asks Stripe to retry while another attempt holds a fresh lock", async () => {
    fake.seed(LOCK, {
      status: "processing",
      processedAt: { toMillis: () => mockClockMs - 30_000 },
    });
    const status = await deliver(intentEvent("payment_intent.succeeded"));
    expect(status).toBeGreaterThanOrEqual(400);
    expect(fake.paths("transactions/")).toEqual([]);
  });

  // An attempt that crashed or timed out (60 s) leaves "processing" behind.
  it("reclaims a lock older than the function timeout and credits", async () => {
    fake.seed(LOCK, {
      status: "processing",
      processedAt: { toMillis: () => mockClockMs - 10 * 60_000 },
    });
    expect(await deliver(intentEvent("payment_intent.succeeded"))).toBe(200);
    expect(balance()).toBe(25);
    expect(fake.get(LOCK).status).toBe("processed");
  });
});

describe("webhook — a failed payment", () => {
  it("does not undo a donation that already succeeded", async () => {
    await deliver(intentEvent("payment_intent.succeeded"));
    await deliver(
      intentEvent("payment_intent.payment_failed", { id: "evt_2" }),
    );
    expect(fake.get(DONATION).status).toBe("completed");
    expect(balance()).toBe(25);
  });

  it("marks a pending donation failed, and a later success still credits", async () => {
    await deliver(
      intentEvent("payment_intent.payment_failed", { id: "evt_2" }),
    );
    expect(fake.get(DONATION)).toMatchObject({
      status: "failed",
      failureReason: "declined",
    });
    await deliver(intentEvent("payment_intent.succeeded"));
    expect(fake.get(DONATION).status).toBe("completed");
    expect(balance()).toBe(25);
  });
});
