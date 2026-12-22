import type { WriteEvent } from "./firestoreFake";

type Handler = (req: unknown, res: unknown) => Promise<void>;
type Trigger = (change: unknown, context: unknown) => Promise<unknown>;

/**
 * Delivers signed-looking events to a webhook handler, then replays
 * onTransactionWrite on every transactions/* write the delivery made, so a
 * test can assert on the treasury overview the way production computes it.
 */
export function createWebhookDelivery(options: {
  fake: { writes: WriteEvent[] };
  constructEvent: jest.Mock;
  trigger: () => Trigger;
}) {
  let replayed = 0;

  async function runTriggers() {
    const events = options.fake.writes.slice(replayed);
    replayed = options.fake.writes.length;
    for (const [i, write] of events.entries()) {
      if (!write.path.startsWith("transactions/")) continue;
      const side = (data: unknown) => ({
        exists: data !== null,
        data: () => data,
      });
      await options.trigger()(
        { before: side(write.before), after: side(write.after) },
        { params: { transactionId: "x" }, eventId: `trig_${replayed}_${i}` },
      );
    }
  }

  /** Delivers `event` to `endpoint`; resolves to the HTTP status. */
  async function deliver(event: object, endpoint: Handler) {
    options.constructEvent.mockReturnValue(event);
    const res: any = { statusCode: 0 };
    res.status = (code: number) => ((res.statusCode = code), res);
    res.send = () => res;
    await endpoint(
      { rawBody: Buffer.from("{}"), headers: { "stripe-signature": "sig" } },
      res,
    );
    await runTriggers();
    return res.statusCode as number;
  }

  return {
    deliver,
    /** Call after fake.reset(), so replay starts from the first write. */
    reset: () => {
      replayed = 0;
    },
  };
}

/** jest.mock("firebase-admin") factory over the Firestore fake's sentinels. */
export function adminMock() {
  const { fieldValue } = require("./firestoreFake");
  const at = (ms: number) => ({
    toMillis: () => ms,
    toDate: () => new Date(ms),
  });
  return {
    apps: ["mock-app"],
    initializeApp: jest.fn(),
    firestore: Object.assign(jest.fn(), {
      FieldValue: fieldValue,
      Timestamp: { fromDate: (d: Date) => at(d.getTime()), now: () => at(0) },
    }),
  };
}

/** jest.mock("firebase-functions") factory: onRequest returns the handler. */
export function functionsMock() {
  return {
    https: { onRequest: (_opts: unknown, handler: unknown) => handler },
    logger: {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
      debug: jest.fn(),
    },
  };
}

/**
 * jest.mock("../utils/stripe") factory. Every Stripe call is a jest.fn();
 * serveStripeState answers the refund and dispute lists from test state.
 */
export function stripeMock() {
  return {
    stripe: {
      webhooks: { constructEvent: jest.fn() },
      charges: { retrieve: jest.fn() },
      refunds: { list: jest.fn() },
      disputes: { list: jest.fn() },
    },
    webhookSecret: "whsec_platform",
    connectWebhookSecret: "whsec_connect",
    stripeLivemode: false,
    NonRetriableError: class NonRetriableError extends Error {},
    TRIAL_PERIOD_DAYS: 7,
    productIdGroup: "prod_group",
    productIdIntergroupA: "prod_a",
    productIdIntergroupB: "prod_b",
  };
}

/** A charge's refunds and disputes as Stripe currently reports them. */
export type ChargeState = {
  refunds: { amount: number; status: string }[];
  disputes: { id: string; amount: number; status: string; created: number }[];
};

export const page = (items: unknown[]) => ({
  autoPagingToArray: async () => [...items],
});

export function serveStripeState(stripe: any, state: ChargeState) {
  stripe.refunds.list.mockImplementation(() => page(state.refunds));
  stripe.disputes.list.mockImplementation(() => page(state.disputes));
}

/** The card donation every reversal test starts from: $25 to group g1. */
export const INTENT = {
  id: "pi_1",
  amount: 2500,
  currency: "usd",
  status: "succeeded",
  created: Math.floor(Date.now() / 1000),
  latest_charge: "ch_1",
  metadata: { groupId: "g1", userId: "donor_1", type: "group_donation" },
};

let eventCount = 0;
export const stripeEvent = (type: string, object: object, extra = {}) => ({
  id: `evt_${++eventCount}`,
  type,
  livemode: false,
  data: { object },
  ...extra,
});

export const disputeOf = (status: string, amount = 2500, id = "dp_1") => ({
  id,
  charge: "ch_1",
  payment_intent: "pi_1",
  amount,
  currency: "usd",
  reason: "fraudulent",
  status,
  created: 1766000000,
  evidence_details: { due_by: 1767225600 },
});
