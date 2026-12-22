/**
 * Card donation refunds through the webhook entry point: signature-checked
 * event -> event lock -> handler -> the treasury overview (onTransactionWrite
 * replayed on every transactions/* write). Stripe's current refunds are test
 * state; Firestore is the fake.
 */
import {
  createWebhookDelivery,
  serveStripeState,
  page,
  stripeEvent as event,
  INTENT,
  type ChargeState,
} from "./fakes/webhookDelivery";

jest.mock("firebase-admin", () =>
  require("./fakes/webhookDelivery").adminMock(),
);
jest.mock("../utils/firebase", () => {
  const { createFirestoreFake } = require("./fakes/firestoreFake");
  const fake = createFirestoreFake();
  return { db: fake.db, messaging: {}, __fake: fake };
});
jest.mock("../utils/stripe", () =>
  require("./fakes/webhookDelivery").stripeMock(),
);
jest.mock("../utils/email", () => ({ sendEmail: jest.fn() }));
jest.mock("firebase-functions", () =>
  require("./fakes/webhookDelivery").functionsMock(),
);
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
import { stripe } from "../utils/stripe";

const fake = require("../utils/firebase").__fake;
const mocked = stripe as any;
const harness = createWebhookDelivery({
  fake,
  constructEvent: mocked.webhooks.constructEvent,
  trigger: () => mockTrigger,
});
const deliver = (evt: object, endpoint = stripeWebhook) =>
  harness.deliver(evt, endpoint as never);

const DONATION = "groups/g1/donations/don_1";
const REFUND_ENTRY = "transactions/stripe_refund_pi_1";
const succeeded = () => event("payment_intent.succeeded", INTENT);
const refunded = () => event("charge.refunded", { id: "ch_1" });
const balance = () => fake.get("treasury_overviews/g1")?.balance ?? 0;
let state: ChargeState;

function seedDonation(fields = {}) {
  fake.reset();
  harness.reset();
  fake.seed(DONATION, {
    userId: "donor_1",
    amount: 2500,
    transactionId: "pi_1",
    status: "pending",
    ...fields,
  });
}

beforeEach(async () => {
  jest.clearAllMocks();
  seedDonation();
  state = { refunds: [], disputes: [] };
  serveStripeState(mocked, state);
  mocked.charges.retrieve.mockResolvedValue({
    id: "ch_1",
    payment_intent: INTENT,
  });
  expect(await deliver(succeeded())).toBe(200);
  expect(balance()).toBe(25);
});

describe("refunds take a donation back out of the treasury", () => {
  it("reverses a full refund and marks the donation refunded", async () => {
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    expect(await deliver(refunded())).toBe(200);
    expect(balance()).toBe(0);
    expect(fake.get(REFUND_ENTRY)).toMatchObject({
      type: "expense",
      amount: 25,
      groupId: "g1",
      source: "stripe",
      paymentIntentId: "pi_1",
    });
    expect(fake.get(DONATION)).toMatchObject({
      status: "refunded",
      amountRefunded: 2500,
    });
  });

  it("keeps one entry equal to the refunds so far, however often events arrive", async () => {
    state.refunds = [{ amount: 1000, status: "succeeded" }];
    await deliver(refunded());
    expect(balance()).toBe(15);
    state.refunds.push({ amount: 500, status: "pending" });
    await deliver(refunded());
    await deliver(refunded());
    expect(balance()).toBe(10);
    expect(fake.paths("transactions/stripe_refund")).toEqual([REFUND_ENTRY]);
    expect(fake.get(DONATION)).toMatchObject({
      status: "completed",
      amountRefunded: 1500,
    });
  });

  it("puts the money back when a refund fails", async () => {
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    await deliver(refunded());
    state.refunds = [{ amount: 2500, status: "failed" }];
    const failed = event("refund.failed", { id: "re_1", charge: "ch_1" });
    expect(await deliver(failed)).toBe(200);
    expect(balance()).toBe(25);
    expect(fake.get(REFUND_ENTRY)).toBeUndefined();
    expect(fake.get(DONATION)).toMatchObject({
      status: "completed",
      amountRefunded: 0,
    });
  });

  it("counts only refunds whose money is leaving", async () => {
    state.refunds = [
      { amount: 500, status: "canceled" },
      { amount: 700, status: "requires_action" },
      { amount: 300, status: "pending" },
    ];
    await deliver(event("refund.updated", { id: "re_2", charge: "ch_1" }));
    expect(balance()).toBe(22);
  });

  it("writes Stripe's latest total when a refund lands mid-sync", async () => {
    state.refunds = [{ amount: 1000, status: "succeeded" }];
    mocked.refunds.list.mockImplementationOnce(() => {
      const before = page([...state.refunds]);
      state.refunds.push({ amount: 500, status: "succeeded" });
      return before;
    });
    await deliver(refunded());
    expect(balance()).toBe(10);
  });
});

describe("refund events out of order", () => {
  it("retries a refund that arrives before the donation is credited", async () => {
    seedDonation();
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    const early = refunded();
    expect(await deliver(early)).toBe(500);
    expect(fake.paths("transactions/")).toEqual([]);
    expect(await deliver(succeeded())).toBe(200);
    expect(await deliver(early)).toBe(200);
    expect(balance()).toBe(0);
    expect(fake.get(DONATION).status).toBe("refunded");
  });

  it("keeps a refunded donation refunded when the success event comes again", async () => {
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    await deliver(refunded());
    expect(await deliver(succeeded())).toBe(200);
    expect(fake.get(DONATION).status).toBe("refunded");
    expect(balance()).toBe(0);
  });
});

describe("a credit that never lands", () => {
  it("stops waiting a day after payment", async () => {
    seedDonation();
    const old = { ...INTENT, created: Date.now() / 1000 - 2 * 86400 };
    mocked.charges.retrieve.mockResolvedValue({
      id: "ch_1",
      payment_intent: old,
    });
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    expect(await deliver(refunded())).toBe(200);
    expect(fake.paths("transactions/")).toEqual([]);
    expect(fake.get(DONATION).status).toBe("refunded");
  });

  it("does not wait on an income record for another group", async () => {
    seedDonation();
    fake.seed("transactions/stripe_pi_1", { groupId: "g2", amount: 25 });
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    expect(await deliver(refunded())).toBe(200);
    expect(fake.paths("transactions/stripe_refund")).toEqual([]);
  });

  it("keeps a refund booked while the success event was running", async () => {
    seedDonation();
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    fake.interceptWrites((path: string) => {
      if (path !== "transactions/stripe_pi_1") return;
      const booked = { status: "refunded", amountRefunded: 2500 };
      fake.seed(DONATION, { ...fake.get(DONATION), ...booked });
    });
    expect(await deliver(succeeded())).toBe(200);
    expect(fake.get(DONATION).status).toBe("refunded");
    expect(balance()).toBe(0);
  });
});

describe("refunds that are not the treasury's", () => {
  it("records a refund of a donation that was never credited, without a debit", async () => {
    seedDonation({ amount: 1000 });
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    expect(await deliver(refunded())).toBe(200);
    expect(fake.paths("transactions/")).toEqual([]);
    expect(fake.get(DONATION)).toMatchObject({
      status: "refunded",
      amountRefunded: 2500,
    });
  });

  it("leaves an uncredited pending donation pending on a partial refund", async () => {
    seedDonation({ amount: 1000 });
    state.refunds = [{ amount: 500, status: "succeeded" }];
    expect(await deliver(refunded())).toBe(200);
    expect(fake.get(DONATION)).toMatchObject({
      status: "pending",
      amountRefunded: 500,
    });
  });

  it("leaves a refunded subscription charge alone", async () => {
    mocked.charges.retrieve.mockResolvedValue({
      id: "ch_2",
      payment_intent: { id: "pi_2", amount: 1200, metadata: {} },
    });
    state.refunds = [{ amount: 1200, status: "succeeded" }];
    expect(await deliver(event("charge.refunded", { id: "ch_2" }))).toBe(200);
    expect(fake.paths("transactions/stripe_refund")).toEqual([]);
    expect(balance()).toBe(25);
  });

  it("ignores a connected account's refund", async () => {
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    const evt = event("charge.refunded", { id: "ch_1" }, { account: "acct_9" });
    expect(await deliver(evt, stripeConnectWebhook)).toBe(200);
    expect(balance()).toBe(25);
    expect(mocked.charges.retrieve).not.toHaveBeenCalled();
  });
});
