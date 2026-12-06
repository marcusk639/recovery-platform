import { LIVE_STRIPE_ACCOUNT } from '../../launchcheck/projects';
import type { PortalConfig, PriceLike, StripeReader } from '../../launchcheck/stripe';
import { TIER_PRICES, TIER_PRICE_VARS } from '../../launchcheck/tiers';

export const portal = (
  features: Partial<Record<keyof PortalConfig['features'], boolean>>,
): PortalConfig => ({
  id: 'bpc_1',
  is_default: true,
  active: true,
  features: Object.fromEntries(Object.entries(features).map(([k, v]) => [k, { enabled: v }])),
});
export const GOOD_PORTAL = portal({
  subscription_update: false,
  payment_method_update: true,
  invoice_history: true,
  subscription_cancel: true,
});

export const priceFor = (name: string, over: Partial<PriceLike> = {}): PriceLike => ({
  id: `price_${name}`,
  livemode: true,
  active: true,
  currency: 'usd',
  unit_amount: TIER_PRICES[name].amount,
  recurring: { interval: TIER_PRICES[name].interval, interval_count: 1 },
  ...over,
});
export const PRICE_ENV = Object.fromEntries(TIER_PRICE_VARS.map((k) => [k, `price_${k}`]));

export function fakeStripe(
  over: Partial<{
    account: string;
    portals: PortalConfig[];
    subs: Record<string, { id: string; status: string }[]>;
    price: (id: string) => PriceLike;
  }> = {},
): StripeReader {
  return {
    accounts: { retrieve: async () => ({ id: over.account ?? LIVE_STRIPE_ACCOUNT }) },
    prices: {
      retrieve: async (id) =>
        (over.price ?? ((i: string) => priceFor(i.replace(/^price_/, ''))))(id),
    },
    billingPortal: {
      configurations: {
        list: async () => ({ data: over.portals ?? [GOOD_PORTAL], has_more: false }),
      },
    },
    subscriptions: {
      list: async ({ price }) => ({ data: over.subs?.[price] ?? [], has_more: false }),
    },
  };
}
