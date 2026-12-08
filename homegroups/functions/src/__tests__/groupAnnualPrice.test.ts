/**
 * getGroupAnnualPrice returns a group price only when it is a fixed, annual
 * USD amount, so no client can show "$X/year" for a price that is monthly,
 * metered or in another currency.
 */

const mockRetrieve = jest.fn();
const mockGetDefaultPrice = jest.fn();

// Mirrors utils/stripe's assertGroupPriceIsAnnual without loading the real
// module, which builds a Stripe client from env at import time.
jest.mock("../utils/stripe", () => ({
  productIdGroup: "prod_group",
  stripe: { prices: { retrieve: (...a: unknown[]) => mockRetrieve(...a) } },
  getDefaultPriceForProduct: (...a: unknown[]) => mockGetDefaultPrice(...a),
  assertGroupPriceIsAnnual: (price: { recurring?: { interval?: string } }) => {
    if (price.recurring?.interval !== "year") {
      throw new Error("Stripe price must be annual");
    }
  },
}));

import { getGroupAnnualPrice } from "../utils/groupPrice";

const price = (overrides: Record<string, unknown> = {}) => ({
  id: "price_full",
  unit_amount: 2400,
  currency: "usd",
  recurring: { interval: "year" },
  ...overrides,
});

describe("getGroupAnnualPrice", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetDefaultPrice.mockResolvedValue("price_full");
    mockRetrieve.mockResolvedValue(price());
  });

  it("returns the group product's default price", async () => {
    await expect(getGroupAnnualPrice()).resolves.toEqual({
      priceId: "price_full",
      unitAmount: 2400,
      currency: "usd",
    });
    expect(mockGetDefaultPrice).toHaveBeenCalledWith("prod_group");
    expect(mockRetrieve).toHaveBeenCalledWith("price_full");
  });

  it("checks a given price id instead of the default", async () => {
    mockRetrieve.mockResolvedValue(
      price({ id: "price_additional", unit_amount: 800 }),
    );
    await expect(getGroupAnnualPrice("price_additional")).resolves.toEqual({
      priceId: "price_additional",
      unitAmount: 800,
      currency: "usd",
    });
    expect(mockGetDefaultPrice).not.toHaveBeenCalled();
    expect(mockRetrieve).toHaveBeenCalledWith("price_additional");
  });

  it("refuses a non-annual price", async () => {
    mockRetrieve.mockResolvedValue(price({ recurring: { interval: "month" } }));
    await expect(getGroupAnnualPrice()).rejects.toThrow(/annual/);
  });

  it("refuses a price with no fixed amount", async () => {
    mockRetrieve.mockResolvedValue(price({ unit_amount: null }));
    await expect(getGroupAnnualPrice()).rejects.toThrow(/fixed/);
  });

  it("refuses a price billed every two years", async () => {
    mockRetrieve.mockResolvedValue(
      price({ recurring: { interval: "year", interval_count: 2 } }),
    );
    await expect(getGroupAnnualPrice()).rejects.toThrow(/every 1 year/);
  });

  it("refuses a metered price", async () => {
    mockRetrieve.mockResolvedValue(
      price({ recurring: { interval: "year", usage_type: "metered" } }),
    );
    await expect(getGroupAnnualPrice()).rejects.toThrow(/metered/);
  });

  it("refuses a price in another currency", async () => {
    mockRetrieve.mockResolvedValue(price({ currency: "eur" }));
    await expect(getGroupAnnualPrice()).rejects.toThrow(/USD/);
  });
});
