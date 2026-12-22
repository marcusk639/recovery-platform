/**
 * A succeeded card donation credits the group's treasury exactly once, on
 * the server. handlePaymentIntentSucceeded writes one income transaction to
 * the top-level `transactions` collection (the one the Treasury screen and
 * reports read), and onTransactionWrite folds it into
 * treasury_overviews/{groupId}. Every transactions/* write is replayed into
 * the real trigger, so the tests assert on the overview a member sees.
 */
import type Stripe from "stripe";

jest.mock("firebase-admin", () => {
  const { fieldValue } = require("./fakes/firestoreFake");
  const fromDate = (date: Date) => ({ toDate: () => date });
  return {
    apps: ["mock-app"],
    initializeApp: jest.fn(),
    firestore: Object.assign(jest.fn(), {
      FieldValue: fieldValue,
      Timestamp: { fromDate, now: () => fromDate(new Date()) },
    }),
  };
});

jest.mock("../utils/firebase", () => {
  const { createFirestoreFake } = require("./fakes/firestoreFake");
  const fake = createFirestoreFake();
  return { db: fake.db, messaging: {}, __fake: fake };
});

jest.mock("../utils/stripe", () => ({
  stripe: {},
  NonRetriableError: class NonRetriableError extends Error {},
  TRIAL_PERIOD_DAYS: 14,
  productIdGroup: "prod_group",
  productIdIntergroupA: "prod_a",
  productIdIntergroupB: "prod_b",
}));

jest.mock("firebase-functions", () => ({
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
      onWrite: (handler: typeof mockTrigger) => {
        mockTrigger = handler;
        return handler;
      },
    }),
  },
}));

import { handlePaymentIntentSucceeded } from "../utils/stripeUtils";
import "../triggers/firestore/onTransactionWrite";
import type { WriteEvent } from "./fakes/firestoreFake";
import * as logger from "firebase-functions/logger";

const fake = require("../utils/firebase").__fake;

const DONATION = "groups/g1/donations/don_1";
const INCOME = "transactions/stripe_pi_1";
const OVERVIEW = "treasury_overviews/g1";

function donationIntent(
  overrides: Partial<Stripe.PaymentIntent> = {},
): Stripe.PaymentIntent {
  return {
    id: "pi_1",
    amount: 2500,
    currency: "usd",
    latest_charge: "ch_1",
    metadata: {
      groupId: "g1",
      userId: "donor_1",
      groupName: "Test Group",
      type: "group_donation",
    },
    ...overrides,
  } as Stripe.PaymentIntent;
}

let replayed = 0;
/** Delivers each new transactions/* write to onTransactionWrite. */
async function runTriggers() {
  const events: WriteEvent[] = fake.writes.slice(replayed);
  replayed = fake.writes.length;
  for (const [i, event] of events.entries()) {
    if (!event.path.startsWith("transactions/")) {
      continue;
    }
    const side = (data: unknown) => ({
      exists: data !== null,
      data: () => data,
    });
    await mockTrigger(
      { before: side(event.before), after: side(event.after) },
      {
        params: { transactionId: event.path.split("/")[1] },
        eventId: `evt_${replayed}_${i}`,
      },
    );
  }
}

async function succeed(intent = donationIntent(), account?: string) {
  await handlePaymentIntentSucceeded(intent, account);
  await runTriggers();
}

beforeEach(() => {
  jest.clearAllMocks();
  fake.reset();
  replayed = 0;
  fake.seed(DONATION, {
    userId: "donor_1",
    amount: 2500,
    paymentMethod: "stripe",
    transactionId: "pi_1",
    status: "pending",
  });
});

describe("handlePaymentIntentSucceeded — card donation credit", () => {
  it("records one income transaction for the amount charged", async () => {
    await succeed();
    expect(fake.paths("transactions/")).toEqual([INCOME]);
    expect(fake.get(INCOME)).toEqual({
      id: "stripe_pi_1",
      groupId: "g1",
      type: "income",
      amount: 25,
      category: "donation",
      description: "Card donation (Stripe)",
      createdBy: "stripe",
      createdAt: "SERVER_TIME",
      source: "stripe",
      paymentIntentId: "pi_1",
      donationId: "don_1",
    });
  });

  it("adds it to the treasury overview the Treasury screen reads", async () => {
    await succeed();
    expect(fake.get(OVERVIEW)).toMatchObject({
      groupId: "g1",
      balance: 25,
      monthlyIncome: 25,
      monthlyExpenses: 0,
    });
  });

  it("credits once when Stripe delivers the event again", async () => {
    await succeed();
    await succeed();
    await succeed(donationIntent(), "acct_should_not_matter");
    expect(fake.paths("transactions/")).toEqual([INCOME]);
    expect(fake.get(OVERVIEW).balance).toBe(25);
    expect(fake.get(OVERVIEW).monthlyIncome).toBe(25);
  });

  it("credits once when two deliveries race", async () => {
    await Promise.all([
      handlePaymentIntentSucceeded(donationIntent()),
      handlePaymentIntentSucceeded(donationIntent()),
    ]);
    await runTriggers();
    expect(fake.get(OVERVIEW).balance).toBe(25);
  });

  it("credits dollars and cents", async () => {
    // The donation must store the same cents (the review of b1c234d9).
    fake.seed(DONATION, { ...fake.get(DONATION), amount: 1999 });
    await succeed(donationIntent({ amount: 1999 }));
    expect(fake.get(INCOME).amount).toBe(19.99);
    expect(fake.get(OVERVIEW).balance).toBe(19.99);
  });

  // getGroupDashboardMetrics reads groups/{id}/transactions, so the
  // webhook still writes that per-group record, once per payment.
  it("keeps one per-group income record per payment", async () => {
    await succeed();
    await succeed();
    expect(fake.paths("groups/g1/transactions/")).toEqual([
      "groups/g1/transactions/pi_1",
    ]);
    expect(fake.get("groups/g1/transactions/pi_1")).toMatchObject({
      type: "income",
      category: "donation",
      amount: 25,
      paymentIntentId: "pi_1",
    });
  });

  it("keeps marking the donation completed", async () => {
    await succeed();
    expect(fake.get(DONATION)).toMatchObject({
      status: "completed",
      completedAt: "SERVER_TIME",
      stripeChargeId: "ch_1",
    });
  });

  it("credits a donation the failed handler marked failed before a retry succeeded", async () => {
    fake.seed(DONATION, { ...fake.get(DONATION), status: "failed" });
    await succeed();
    expect(fake.get(DONATION).status).toBe("completed");
    expect(fake.get(OVERVIEW).balance).toBe(25);
  });

  // Changed on purpose: it used to credit with no donation record. Only
  // createStripePaymentIntent creates donations, with the cents it charged.
  it("does not credit when the donation record is missing", async () => {
    fake.reset();
    await succeed();
    expect(fake.paths("transactions/")).toEqual([]);
    expect(fake.get(OVERVIEW)).toBeUndefined();
  });

  // Rules keep clients off stripe_* records; if one exists anyway with a
  // different amount, say so loudly instead of silently keeping it.
  it("logs an error only when an existing income record disagrees", async () => {
    await succeed();
    await succeed();
    expect(logger.error).not.toHaveBeenCalled();
    fake.seed(INCOME, { ...fake.get(INCOME), amount: 1 });
    await succeed();
    expect(fake.get(INCOME).amount).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(
      "Donation income record does not match its PaymentIntent",
      expect.objectContaining({ groupId: "g1" }),
    );
  });

  it("never names the donor on the member-readable transaction", async () => {
    await succeed();
    expect(JSON.stringify(fake.get(INCOME))).not.toContain("donor_1");
  });

  it("lets a failed write throw so Stripe retries", async () => {
    const original = fake.db.collection;
    fake.db.collection = (name: string) => {
      const ref = original(name);
      if (name !== "transactions") {
        return ref;
      }
      return {
        ...ref,
        doc: (id: string) => ({
          ...ref.doc(id),
          create: () => Promise.reject(new Error("UNAVAILABLE")),
        }),
      };
    };
    try {
      await expect(
        handlePaymentIntentSucceeded(donationIntent()),
      ).rejects.toThrow("UNAVAILABLE");
    } finally {
      fake.db.collection = original;
    }
  });
});

describe("handlePaymentIntentSucceeded — nothing is credited", () => {
  const credited = () => fake.paths("transactions/").length > 0;

  it.each([
    [
      "a non-donation intent",
      { metadata: { type: "subscription", groupId: "g1" } },
    ],
    ["a donation with no group", { metadata: { type: "group_donation" } }],
    ["a zero amount", { amount: 0 }],
    ["a non-USD charge", { currency: "eur" }],
  ])("for %s", async (_label, overrides) => {
    await succeed(donationIntent(overrides as Partial<Stripe.PaymentIntent>));
    expect(credited()).toBe(false);
    expect(fake.get(OVERVIEW)).toBeUndefined();
  });

  // Donation intents are destination charges created on the platform
  // account, so their events never come from a connected account. A
  // connected account can create its own intents with any metadata.
  it("for an intent on a connected account", async () => {
    await succeed(donationIntent(), "acct_123");
    expect(credited()).toBe(false);
  });

  it("leaves non-donation intents' records alone", async () => {
    await succeed(donationIntent({ metadata: { type: "other" } } as never));
    expect(fake.get(DONATION).status).toBe("pending");
  });
});
