import { fail, pass, type Check } from '../preflight/checks';
import { LIVE_STRIPE_ACCOUNT, RUNBOOK } from './projects';
import { TIER_PRICES, type ExpectedPrice } from './tiers';

type List<T> = Promise<{ data: T[]; has_more: boolean }>;
export type PortalConfig = {
  id: string;
  is_default: boolean;
  active: boolean;
  features: {
    subscription_update?: { enabled: boolean };
    payment_method_update?: { enabled: boolean };
    invoice_history?: { enabled: boolean };
    subscription_cancel?: { enabled: boolean };
  };
};
export type PriceLike = {
  id: string;
  livemode: boolean;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  recurring: { interval: string; interval_count: number } | null;
};
/** The read-only Stripe calls these checks make; the real client satisfies it. */
export type StripeReader = {
  accounts: { retrieve(): Promise<{ id: string }> };
  prices: { retrieve(id: string): Promise<PriceLike> };
  billingPortal: {
    configurations: {
      list(p: { is_default: boolean; active: boolean; limit: number }): List<PortalConfig>;
    };
  };
  subscriptions: {
    list(p: {
      price: string;
      status: 'all';
      limit: number;
      starting_after?: string;
    }): List<{ id: string; status: string }>;
  };
};

/** Refuses anything but a restricted live key; the message never repeats the key. */
export function keyProblem(key: string): string | undefined {
  if (/^sk_/.test(key)) {
    return 'STRIPE_LAUNCHCHECK_KEY is a secret (sk_) key; refusing. Create a restricted rk_live_ key with read access only';
  }
  if (!/^rk_live_/.test(key))
    return 'STRIPE_LAUNCHCHECK_KEY must be a restricted live key (rk_live_)';
  return undefined;
}

/** Names a Stripe error by type/code only: its message can quote part of the key. */
export const stripeErrorName = (err: unknown) => {
  const e = err as { type?: string; code?: string; statusCode?: number; name?: string };
  return [e.type ?? e.name ?? 'error', e.code, e.statusCode].filter(Boolean).join(' ');
};

/** M2 (b): one default portal configuration, Switch plans off, the other three features on. */
export function portalCheck(stripe: StripeReader): Check {
  return {
    name: 'M2b Customer Portal: one default config, Switch plans off',
    async run() {
      const { data } = await stripe.billingPortal.configurations.list({
        is_default: true,
        active: true,
        limit: 10,
      });
      const hint = `Stripe Dashboard (live) -> Settings -> Billing -> Customer portal (M2 b, Phase 3 in ${RUNBOOK})`;
      if (data.length !== 1)
        return fail(`${data.length} active default portal configurations, expected 1. ${hint}`);
      const f = data[0].features;
      const problems = [
        f.subscription_update?.enabled !== false && 'Switch plans is on',
        f.payment_method_update?.enabled !== true && 'payment method update is off',
        f.invoice_history?.enabled !== true && 'invoice history is off',
        f.subscription_cancel?.enabled !== true && 'cancel is off',
      ].filter(Boolean);
      return problems.length
        ? fail(`${data[0].id}: ${problems.join(', ')}. ${hint}`)
        : pass(`${data[0].id}: Switch plans off; payment method, invoices, cancel on`);
    },
  };
}

const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

/** C7b: nobody is still subscribed on the legacy prices (cancelLegacySubscriptions.ts). */
export function legacySubscriptionsCheck(
  stripe: StripeReader,
  legacyPrices: readonly string[],
): Check {
  return {
    name: 'C7b no active/trialing/past_due subs on legacy prices',
    async run() {
      // Keyed by id: a two-item legacy subscription (house + guest price) is listed under both.
      const liveById = new Map<string, string>();
      for (const price of legacyPrices) {
        let starting_after: string | undefined;
        for (let page = 0; page < 20; page++) {
          const res = await stripe.subscriptions.list({
            price,
            status: 'all',
            limit: 100,
            starting_after,
          });
          for (const s of res.data) {
            if (LIVE_STATUSES.has(s.status)) liveById.set(s.id, `${s.id} (${s.status})`);
          }
          if (!res.has_more || res.data.length === 0) break;
          starting_after = res.data[res.data.length - 1].id;
        }
      }
      const live = [...liveById.values()];
      return live.length
        ? fail(
            `${live.length} legacy subscription(s) still live: ${live.join(', ')}. Cancel them with npm run ` +
              `legacy:cancel in regroup/functions (C7b, Phase 3 in ${RUNBOOK})`,
          )
        : pass(`no live subscriptions on ${legacyPrices.join(', ')}`);
    },
  };
}

/** Port of verifyLive (functions/src/scripts/verifyLiveStripe.ts): one price's problems. */
export function priceProblems(p: PriceLike, want: ExpectedPrice): string[] {
  return [
    !p.livemode && 'not live',
    !p.active && 'archived',
    p.unit_amount !== want.amount && `amount ${p.unit_amount}, expected ${want.amount}`,
    p.recurring?.interval !== want.interval &&
      `interval ${p.recurring?.interval}, expected ${want.interval}`,
    p.currency !== 'usd' && `currency ${p.currency}, expected usd`,
    p.recurring?.interval_count !== 1 &&
      `every ${p.recurring?.interval_count} ${p.recurring?.interval}s, expected every 1`,
  ].filter((x): x is string => Boolean(x));
}

/** C2: the key's account is Regroup's, and the 12 tier prices are live, active, USD, as sold. */
export function tierPricesCheck(
  stripe: StripeReader,
  prices: () => { env: Record<string, string>; source: string },
): Check {
  return {
    name: 'C2 12 tier prices live, active, USD, at the sold amounts',
    async run() {
      const account = await stripe.accounts.retrieve();
      if (account.id !== LIVE_STRIPE_ACCOUNT) {
        return fail(`the key belongs to ${account.id}, expected ${LIVE_STRIPE_ACCOUNT}`);
      }
      const { env, source } = prices();
      const problems: string[] = [];
      for (const [name, want] of Object.entries(TIER_PRICES)) {
        const id = env[name];
        if (!id) {
          problems.push(`${name} unset in ${source}`);
          continue;
        }
        try {
          const p = priceProblems(await stripe.prices.retrieve(id), want);
          if (p.length) problems.push(`${name}: ${p.join(', ')}`);
        } catch (err) {
          problems.push(`${name}: ${stripeErrorName(err)}`);
        }
      }
      return problems.length
        ? fail(`${problems.join('; ')} (prices from ${source}). See go-live C2 (${RUNBOOK})`)
        : pass(
            `account ${account.id}; all ${Object.keys(TIER_PRICES).length} prices OK (from ${source})`,
          );
    },
  };
}
