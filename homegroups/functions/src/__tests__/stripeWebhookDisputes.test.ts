/**
 * Disputes on card donations through the webhook entry point, down to the
 * treasury overview (onTransactionWrite replayed on every transactions/*
 * write) and the super-admin alert. Stripe's current refunds and disputes
 * are test state; Firestore is the fake.
 */
import {
  createWebhookDelivery,
  serveStripeState,
  stripeEvent as event,
  disputeOf,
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
const mockSendEmail = jest.fn();
jest.mock("../utils/email", () => ({ sendEmail: mockSendEmail }));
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

import { stripeWebhook } from "../http/stripeWebhook";
import "../triggers/firestore/onTransactionWrite";
import * as logger from "firebase-functions/logger";
import { stripe } from "../utils/stripe";

const fake = require("../utils/firebase").__fake;
const mocked = stripe as any;
const harness = createWebhookDelivery({
  fake,
  constructEvent: mocked.webhooks.constructEvent,
  trigger: () => mockTrigger,
});
const deliver = (evt: object) => harness.deliver(evt, stripeWebhook as never);

const DONATION = "groups/g1/donations/don_1";
const CHARGEBACK = "transactions/stripe_dispute_pi_1";
const RECORD = "stripe_disputes/dp_1";
const balance = () => fake.get("treasury_overviews/g1")?.balance ?? 0;
const opened = (d = disputeOf("needs_response")) =>
  event("charge.dispute.created", d);
const closed = (status: string, amount?: number) =>
  event("charge.dispute.closed", disputeOf(status, amount));
let state: ChargeState;

/** Stripe now reports the charge's dispute with this status. */
const disputeIs = (status: string, amount?: number) => {
  state.disputes = [disputeOf(status, amount)];
};

beforeEach(async () => {
  jest.clearAllMocks();
  mockSendEmail.mockResolvedValue(undefined);
  fake.reset();
  harness.reset();
  fake.seed("groups/g1", { name: "Tuesday <b>Night</b>" });
  fake.seed(DONATION, {
    userId: "donor_1",
    amount: 2500,
    transactionId: "pi_1",
    status: "pending",
  });
  fake.seed("users/sa_1", { role: "superAdmin", email: "ops@example.org" });
  fake.seed("users/member_1", { role: "user", email: "member@example.org" });
  state = { refunds: [], disputes: [] };
  serveStripeState(mocked, state);
  mocked.charges.retrieve.mockResolvedValue({
    id: "ch_1",
    payment_intent: INTENT,
  });
  expect(await deliver(event("payment_intent.succeeded", INTENT))).toBe(200);
  expect(balance()).toBe(25);
});

describe("a new dispute", () => {
  it("is recorded, flags the donation and emails super admins only", async () => {
    disputeIs("needs_response");
    expect(await deliver(opened())).toBe(200);
    expect(fake.get(RECORD)).toMatchObject({
      status: "needs_response",
      groupId: "g1",
    });
    expect(fake.get(DONATION)).toMatchObject({
      disputeId: "dp_1",
      disputeStatus: "needs_response",
    });
    expect(balance()).toBe(25);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const mail = mockSendEmail.mock.calls[0][0];
    expect(mail.to).toBe("ops@example.org");
    expect(mail.html).toContain("dashboard.stripe.com/test/disputes/dp_1");
    expect(mail.html).toContain("Tuesday &lt;b&gt;Night&lt;/b&gt;");
    expect(mail.html).not.toContain("donor_1");
  });

  it("never fails the event when no super admin can be emailed", async () => {
    disputeIs("needs_response");
    fake.seed("users/sa_1", { role: "user", email: "ops@example.org" });
    expect(await deliver(opened())).toBe(200);
    expect(fake.get(RECORD).alertFailedAt).toBeDefined();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("DISPUTE ALERT NOT SENT"),
      expect.anything(),
    );
    fake.seed("users/sa_1", { role: "superAdmin", email: "ops@example.org" });
    await deliver(opened());
    await deliver(opened());
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it("is alerted even before the donation's credit lands", async () => {
    fake.reset();
    harness.reset();
    fake.seed("groups/g1", { name: "Tuesday Night" });
    fake.seed(DONATION, { amount: 2500, transactionId: "pi_1" });
    fake.seed("users/sa_1", { role: "superAdmin", email: "ops@example.org" });
    disputeIs("needs_response");
    expect(await deliver(opened())).toBe(500);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][0].html).toContain("Tuesday Night");
  });

  it("on a non-donation charge is recorded and alerted, nothing else", async () => {
    mocked.charges.retrieve.mockResolvedValue({
      id: "ch_3",
      payment_intent: { id: "pi_3", amount: 1200, metadata: {} },
    });
    state.disputes = [disputeOf("needs_response", 1200, "dp_3")];
    const sub = {
      ...disputeOf("needs_response", 1200, "dp_3"),
      charge: "ch_3",
    };
    expect(await deliver(opened(sub))).toBe(200);
    expect(fake.get("stripe_disputes/dp_3")).toBeDefined();
    expect(fake.get(DONATION).disputeId).toBeUndefined();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });
});

describe("a closed dispute", () => {
  it("debits the treasury once when lost", async () => {
    disputeIs("needs_response");
    await deliver(opened());
    disputeIs("lost");
    expect(await deliver(closed("lost"))).toBe(200);
    await deliver(closed("lost"));
    expect(balance()).toBe(0);
    expect(fake.get(CHARGEBACK)).toMatchObject({
      type: "expense",
      amount: 25,
      groupId: "g1",
    });
    expect(fake.get(DONATION).disputeStatus).toBe("lost");
    expect(fake.get(RECORD).status).toBe("lost");
  });

  it("leaves the treasury alone when won", async () => {
    disputeIs("won");
    expect(await deliver(closed("won"))).toBe(200);
    expect(balance()).toBe(25);
    expect(fake.get(CHARGEBACK)).toBeUndefined();
    expect(fake.get(DONATION).disputeStatus).toBe("won");
  });

  it("never takes out more than the donation put in", async () => {
    disputeIs("lost", 9900);
    await deliver(closed("lost", 9900));
    expect(balance()).toBe(0);
  });

  it("and a refund together never take out more than the donation", async () => {
    state.refunds = [{ amount: 2500, status: "succeeded" }];
    await deliver(event("charge.refunded", { id: "ch_1" }));
    disputeIs("lost");
    await deliver(closed("lost"));
    expect(balance()).toBe(0);
    expect(fake.get(CHARGEBACK)).toBeUndefined();
  });

  it("keeps its outcome when the created event arrives late", async () => {
    disputeIs("lost");
    await deliver(closed("lost"));
    expect(await deliver(opened())).toBe(200);
    expect(fake.get(RECORD).status).toBe("lost");
    expect(fake.get(DONATION).disputeStatus).toBe("lost");
    expect(balance()).toBe(0);
  });
});
