/**
 * A referral reward (30 days added to the referrer's subscription) is given
 * once, even when the event that triggers it is processed again: Stripe
 * redelivers events, and the webhook reclaims the lock of an attempt that
 * crashed or timed out and re-runs it. The Stripe subscription is modelled,
 * so a second extension would move its period end again.
 */
import type Stripe from "stripe";

const DAY = 24 * 60 * 60;
const PERIOD_END = 1_800_000_000;
let mockPeriodEnd = PERIOD_END;
const mockUpdate = jest.fn(
  async (_id: string, params: { trial_end: number }) => {
    mockPeriodEnd = params.trial_end;
    return {};
  },
);

jest.mock("firebase-admin", () => {
  const { fieldValue } = require("./fakes/firestoreFake");
  return {
    apps: ["mock-app"],
    initializeApp: jest.fn(),
    firestore: Object.assign(jest.fn(), { FieldValue: fieldValue }),
  };
});

jest.mock("../utils/firebase", () => {
  const { createFirestoreFake } = require("./fakes/firestoreFake");
  const fake = createFirestoreFake();
  return {
    db: fake.db,
    messaging: { sendEachForMulticast: jest.fn() },
    __fake: fake,
  };
});

jest.mock("../utils/stripe", () => ({
  stripe: {
    subscriptions: {
      retrieve: async (id: string) => ({
        id,
        current_period_end: mockPeriodEnd,
      }),
      update: (id: string, params: { trial_end: number }) =>
        mockUpdate(id, params),
    },
  },
  NonRetriableError: class NonRetriableError extends Error {},
  TRIAL_PERIOD_DAYS: 7,
  productIdGroup: "prod_group",
  productIdIntergroupA: "prod_a",
  productIdIntergroupB: "prod_b",
}));

import { handleSubscriptionUpdated } from "../utils/stripeUtils";

const fake = require("../utils/firebase").__fake;
const REFERRAL = "referrals/ref_1";

/** The referred group's subscription turning active after its trial. */
const activate = () =>
  handleSubscriptionUpdated(
    {
      id: "sub_referred",
      status: "active",
      cancel_at_period_end: false,
    } as Stripe.Subscription,
    { status: "trialing" },
  );

beforeEach(() => {
  jest.clearAllMocks();
  fake.reset();
  mockPeriodEnd = PERIOD_END;
  fake.seed("groups/referred", {
    stripeSubscriptionId: "sub_referred",
    referralCode: "CODE1",
    admins: ["referred_admin"],
  });
  fake.seed("groups/referrer", {
    admins: ["referrer_1"],
    subscriptionStatus: "active",
    stripeSubscriptionId: "sub_referrer",
  });
  fake.seed(REFERRAL, {
    code: "CODE1",
    referredGroupId: "referred",
    referrerId: "referrer_1",
    status: "pending",
  });
});

describe("referral reward — given once", () => {
  it("adds 30 days and marks the referral converted", async () => {
    await activate();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockPeriodEnd).toBe(PERIOD_END + 30 * DAY);
    expect(fake.get(REFERRAL)).toMatchObject({
      status: "converted",
      rewardApplied: true,
    });
  });

  it("does not add 30 more days when the event is processed again", async () => {
    await activate();
    await activate();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockPeriodEnd).toBe(PERIOD_END + 30 * DAY);
  });

  // The webhook reclaims the lock of an attempt that crashed or timed out
  // and runs the event again.
  it("does not add 30 more days after an attempt crashed once Stripe extended it", async () => {
    let crashed = false;
    fake.interceptWrites((path: string, after: any) => {
      if (path === REFERRAL && after?.status === "converted" && !crashed) {
        crashed = true;
        throw new Error("function timed out");
      }
    });
    await activate();
    await activate();
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockPeriodEnd).toBe(PERIOD_END + 30 * DAY);
  });

  it("gives one reward when two attempts run at once", async () => {
    await Promise.all([activate(), activate()]);
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockPeriodEnd).toBe(PERIOD_END + 30 * DAY);
    expect(fake.get(REFERRAL).status).toBe("converted");
  });

  it("puts the referral back to pending when Stripe fails, so a retry can reward it", async () => {
    mockUpdate.mockRejectedValueOnce(new Error("Stripe unavailable"));
    await activate();
    expect(fake.get(REFERRAL).status).toBe("pending");
    expect(mockPeriodEnd).toBe(PERIOD_END);

    await activate();
    expect(mockPeriodEnd).toBe(PERIOD_END + 30 * DAY);
    expect(fake.get(REFERRAL)).toMatchObject({
      status: "converted",
      rewardApplied: true,
    });
  });

  it("converts without a reward when the referrer has no subscription", async () => {
    fake.seed("groups/referrer", { admins: ["referrer_1"] });
    await activate();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(fake.get(REFERRAL)).toMatchObject({
      status: "converted",
      rewardApplied: false,
    });
  });
});
