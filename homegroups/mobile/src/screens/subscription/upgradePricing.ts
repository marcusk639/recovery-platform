import type {AnnualPrice} from '../homegroup/groupOverview/groupOverviewRules';

export const PRICE_ON_PAYMENT_PAGE =
  "You'll see the price on the secure payment page next.";

/** "$24" or "$12.50"; whole dollars print without cents. */
export function formatUsd(amount: number): string {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

/**
 * The upgrade price in dollars, or null until the live price has loaded (or
 * if it could not, or is not in USD), so the screen shows no amount rather
 * than a stale or mislabeled one. The upgrade checkout always charges the
 * group product's full default price; it never applies a multi-group discount.
 */
export function upgradePriceUsd(price: AnnualPrice | null): number | null {
  return price && price.currency.toLowerCase() === 'usd'
    ? price.unitAmount / 100
    : null;
}
