/**
 * getGroupSubscriptionInfo reports what the group actually pays: the price on
 * its own Stripe subscription, not a hard-coded amount. The web Billing page
 * shows it as the plan.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockOnCall(...args: any[]) {
  if (typeof args[0] === "function") return args[0];
  if (typeof args[1] === "function") return args[1];
  return args[0];
}

jest.mock("firebase-functions/v2/https", () => ({
  onCall: mockOnCall,
  HttpsError: class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
      this.name = "HttpsError";
    }
  },
}));

jest.mock("firebase-functions/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const mockGroupGet = jest.fn();
jest.mock("../utils/firebase", () => ({
  db: {
    collection: () => ({ doc: () => ({ get: () => mockGroupGet() }) }),
  },
}));

const mockSubscriptionRetrieve = jest.fn();
jest.mock("../utils/stripe", () => ({
  productIdGroup: "prod_group",
  stripe: {
    subscriptions: {
      retrieve: (...a: unknown[]) => mockSubscriptionRetrieve(...a),
    },
    customers: {
      retrieve: () => Promise.resolve({ id: "cus_1", email: null, name: null }),
    },
  },
}));

import { getGroupSubscriptionInfo } from "../callable/getGroupSubscriptionInfo";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = getGroupSubscriptionInfo as unknown as (req: any) => Promise<any>;
const request = { auth: { uid: "admin1" }, data: { groupId: "g1" } };

const groupDoc = (overrides: Record<string, unknown> = {}) => ({
  exists: true,
  data: () => ({
    admins: ["admin1"],
    memberCount: 5,
    stripeSubscriptionId: "sub_1",
    stripeCustomerId: "cus_1",
    subscriptionStatus: "active",
    ...overrides,
  }),
});

const item = (
  product: string,
  unitAmount: number | null,
  interval = "year",
  currency = "usd",
) => ({
  id: `si_${product}`,
  quantity: 1,
  current_period_start: 1,
  current_period_end: 2,
  price: {
    id: `price_${product}`,
    product,
    unit_amount: unitAmount,
    currency,
    recurring: { interval },
  },
});

const subscriptionWith = (items: unknown[]) => ({
  id: "sub_1",
  status: "active",
  current_period_start: 1,
  current_period_end: 2,
  cancel_at_period_end: false,
  items: { data: items },
  latest_invoice: null,
});

describe("getGroupSubscriptionInfo plan price", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGroupGet.mockResolvedValue(groupDoc());
    mockSubscriptionRetrieve.mockResolvedValue(
      subscriptionWith([item("prod_group", 2400)]),
    );
  });

  it("reports the price on the group's own subscription", async () => {
    const result = await call(request);
    expect(result.planPrice).toEqual({
      unitAmount: 2400,
      currency: "usd",
      interval: "year",
    });
    expect(result.annualCost).toBe(24);
  });

  it("reports a grandfathered price rather than the current one", async () => {
    mockSubscriptionRetrieve.mockResolvedValue(
      subscriptionWith([item("prod_group", 1200)]),
    );
    const result = await call(request);
    expect(result.planPrice.unitAmount).toBe(1200);
    expect(result.annualCost).toBe(12);
  });

  it("picks the group product's item when the subscription has others", async () => {
    mockSubscriptionRetrieve.mockResolvedValue(
      subscriptionWith([item("prod_other", 500), item("prod_group", 2400)]),
    );
    expect((await call(request)).planPrice.unitAmount).toBe(2400);
  });

  it("finds the group's recorded price when it sits on another product", async () => {
    mockGroupGet.mockResolvedValue(
      groupDoc({ stripePriceIdGroup: "price_prod_additional" }),
    );
    mockSubscriptionRetrieve.mockResolvedValue(
      subscriptionWith([item("prod_other", 500), item("prod_additional", 800)]),
    );
    expect((await call(request)).planPrice.unitAmount).toBe(800);
  });

  it("reports a non-annual price as such, with no annual cost", async () => {
    mockSubscriptionRetrieve.mockResolvedValue(
      subscriptionWith([item("prod_group", 200, "month")]),
    );
    const result = await call(request);
    expect(result.planPrice).toEqual({
      unitAmount: 200,
      currency: "usd",
      interval: "month",
    });
    expect(result.annualCost).toBeNull();
  });

  it("reports no price, not a made-up one, when the group has no subscription", async () => {
    mockGroupGet.mockResolvedValue(groupDoc({ stripeSubscriptionId: null }));
    const result = await call(request);
    expect(result.planPrice).toBeNull();
    expect(result.annualCost).toBeNull();
  });

  it("reports no price when Stripe cannot be reached", async () => {
    mockSubscriptionRetrieve.mockRejectedValue(new Error("Stripe down"));
    const result = await call(request);
    expect(result.planPrice).toBeNull();
    expect(result.annualCost).toBeNull();
  });

  it("reports no price for a price without a fixed amount", async () => {
    mockSubscriptionRetrieve.mockResolvedValue(
      subscriptionWith([item("prod_group", null)]),
    );
    expect((await call(request)).planPrice).toBeNull();
  });

  it("still refuses non-admins", async () => {
    await expect(
      call({ ...request, auth: { uid: "someone" } }),
    ).rejects.toMatchObject({
      code: "permission-denied",
    });
  });
});
