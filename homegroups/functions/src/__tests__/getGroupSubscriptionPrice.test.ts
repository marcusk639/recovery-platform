/**
 * getGroupSubscriptionPrice returns the annual price that group checkout
 * charges (the group product's default price), so clients can show the live
 * amount instead of a hard-coded one.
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

const mockRetrieve = jest.fn();
const mockGetDefaultPrice = jest.fn();
const mockStripeConfig: { productIdGroup: string | undefined } = {
  productIdGroup: "prod_group",
};

// Mirrors utils/stripe's assertGroupPriceIsAnnual without loading the real
// module, which builds a Stripe client from env at import time.
jest.mock("../utils/stripe", () => ({
  get productIdGroup() {
    return mockStripeConfig.productIdGroup;
  },
  stripe: { prices: { retrieve: (...a: unknown[]) => mockRetrieve(...a) } },
  getDefaultPriceForProduct: (...a: unknown[]) => mockGetDefaultPrice(...a),
  assertGroupPriceIsAnnual: (price: { recurring?: { interval?: string } }) => {
    if (price.recurring?.interval !== "year") {
      throw new Error("Stripe price must be annual");
    }
  },
}));

import { getGroupSubscriptionPrice } from "../callable/getGroupSubscriptionPrice";
import * as logger from "firebase-functions/logger";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = getGroupSubscriptionPrice as unknown as (req: any) => Promise<any>;
const signedIn = { auth: { uid: "u1" }, data: {} };

const annualPrice = (overrides: Record<string, unknown> = {}) => ({
  id: "price_annual",
  unit_amount: 2400,
  currency: "usd",
  recurring: { interval: "year" },
  ...overrides,
});

describe("getGroupSubscriptionPrice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStripeConfig.productIdGroup = "prod_group";
    mockGetDefaultPrice.mockResolvedValue("price_annual");
    mockRetrieve.mockResolvedValue(annualPrice());
  });

  it("returns the amount checkout charges, from the product's default price", async () => {
    await expect(call(signedIn)).resolves.toEqual({
      unitAmount: 2400,
      currency: "usd",
      interval: "year",
    });
    expect(mockGetDefaultPrice).toHaveBeenCalledWith("prod_group");
    expect(mockRetrieve).toHaveBeenCalledWith("price_annual");
  });

  it("rejects an unauthenticated caller before touching Stripe", async () => {
    await expect(call({ data: {} })).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(mockRetrieve).not.toHaveBeenCalled();
  });

  it("fails when the group product is not configured", async () => {
    mockStripeConfig.productIdGroup = undefined;
    await expect(call(signedIn)).rejects.toMatchObject({
      code: "failed-precondition",
    });
  });

  it("refuses a non-annual default price rather than show a wrong amount", async () => {
    mockRetrieve.mockResolvedValue(
      annualPrice({ recurring: { interval: "month" } }),
    );
    await expect(call(signedIn)).rejects.toMatchObject({ code: "internal" });
  });

  it("refuses a price with no fixed amount", async () => {
    mockRetrieve.mockResolvedValue(annualPrice({ unit_amount: null }));
    await expect(call(signedIn)).rejects.toMatchObject({ code: "internal" });
  });

  it("hides Stripe error details from the client", async () => {
    mockRetrieve.mockRejectedValue(new Error("No such price: price_annual"));
    await expect(call(signedIn)).rejects.toMatchObject({
      code: "internal",
      message: "Failed to load the group subscription price.",
    });
  });
});

describe("getGroupSubscriptionPrice — contract and diagnostics", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockStripeConfig.productIdGroup = "prod_group";
    mockGetDefaultPrice.mockResolvedValue("price_annual");
    mockRetrieve.mockResolvedValue(annualPrice());
  });

  // The mobile hook validates all three keys; the web page checks
  // unitAmount and currency.
  it("returns exactly unitAmount, currency and interval", async () => {
    const result = await call(signedIn);
    expect(Object.keys(result).sort()).toEqual([
      "currency",
      "interval",
      "unitAmount",
    ]);
  });

  it("refuses a price in another currency", async () => {
    mockRetrieve.mockResolvedValue(annualPrice({ currency: "eur" }));
    await expect(call(signedIn)).rejects.toMatchObject({ code: "internal" });
  });

  it("logs a misconfigured price differently from a Stripe outage", async () => {
    mockRetrieve.mockResolvedValue(annualPrice({ unit_amount: null }));
    await expect(call(signedIn)).rejects.toMatchObject({ code: "internal" });
    expect(logger.error).toHaveBeenLastCalledWith(
      "Group subscription price is misconfigured:",
      expect.any(Error),
    );

    const outage = Object.assign(new Error("connection reset"), {
      type: "StripeConnectionError",
    });
    mockRetrieve.mockRejectedValue(outage);
    await expect(call(signedIn)).rejects.toMatchObject({ code: "internal" });
    expect(logger.error).toHaveBeenLastCalledWith(
      "Stripe request for the group price failed:",
      outage,
    );
  });

  it("logs a Stripe outage wrapped by getDefaultPriceForProduct as an outage", async () => {
    const wrapped = Object.assign(
      new Error("Failed to get default price for product prod_group: reset"),
      { cause: { type: "StripeConnectionError" } },
    );
    mockGetDefaultPrice.mockRejectedValue(wrapped);
    await expect(call(signedIn)).rejects.toMatchObject({ code: "internal" });
    expect(logger.error).toHaveBeenLastCalledWith(
      "Stripe request for the group price failed:",
      wrapped,
    );
  });
});
