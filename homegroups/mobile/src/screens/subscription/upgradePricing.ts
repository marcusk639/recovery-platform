export interface MultiGroupPricingResult {
  fullPriceUsd: number;
  additionalPriceUsd: number;
  existingActiveGroupCount: number;
  isFirstGroup: boolean;
  recommendedPriceUsd: number;
  additionalPriceId: string | null;
}

export const PRICE_ON_PAYMENT_PAGE =
  "You'll see the price on the secure payment page next.";

/** "$24" or "$12.50"; whole dollars print without cents. */
export function formatUsd(amount: number): string {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

/**
 * What the upgrade screen shows. `amountUsd` is null until the live price has
 * loaded (or if it could not), so the screen shows no amount rather than a
 * stale one.
 */
export function upgradePriceView(pricing: MultiGroupPricingResult | null) {
  if (!pricing) {
    return {amountUsd: null, isMultiGroup: false};
  }
  const isMultiGroup = !pricing.isFirstGroup;
  return {
    amountUsd: isMultiGroup ? pricing.additionalPriceUsd : pricing.fullPriceUsd,
    isMultiGroup,
  };
}
