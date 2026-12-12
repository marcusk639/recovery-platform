import {
  stripe,
  productIdGroup,
  getDefaultPriceForProduct,
  assertGroupPriceIsAnnual,
} from "./stripe";

/**
 * A group subscription price as clients show it: a fixed annual amount in
 * cents. Clients format it as "$X/year", so only USD is accepted.
 */
export interface GroupAnnualPrice {
  priceId: string;
  unitAmount: number;
  currency: "usd";
}

/**
 * The group product's default price, or the given price, checked to be a
 * fixed (not metered) USD amount billed every year. Throws on anything else,
 * so a misconfigured price is shown nowhere and never charged as "$X/year".
 */
export async function getGroupAnnualPrice(
  priceId?: string,
): Promise<GroupAnnualPrice> {
  if (!priceId && !productIdGroup) {
    throw new Error("Stripe product ID for groups is not configured.");
  }
  const id = priceId ?? (await getDefaultPriceForProduct(productIdGroup!));
  const price = await stripe.prices.retrieve(id);
  assertGroupPriceIsAnnual(price);
  // Missing in mocks only; Stripe always sends it.
  if ((price.recurring?.interval_count ?? 1) !== 1) {
    throw new Error(`Stripe price ${id} must bill every 1 year`);
  }
  if (price.recurring?.usage_type === "metered") {
    throw new Error(`Stripe price ${id} is metered, not a fixed amount`);
  }
  if (typeof price.unit_amount !== "number") {
    throw new Error(`Stripe price ${id} has no fixed unit_amount`);
  }
  if (price.currency !== "usd") {
    throw new Error(
      `Stripe price ${id} must be in USD (got ${price.currency})`,
    );
  }
  return { priceId: id, unitAmount: price.unit_amount, currency: "usd" };
}
