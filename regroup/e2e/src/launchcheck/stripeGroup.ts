import { fail, pass, skip, type Check } from '../preflight/checks';
import { checkTarget, DRIFT_TARGETS, DriftError, type DriftEndpoint } from '../webhookDrift';
import type { LaunchState } from './gcp/runtime';
import type { Group } from './groups';
import { RUNBOOK, type ProjectSpec } from './projects';
import {
  keyProblem,
  legacySubscriptionsCheck,
  portalCheck,
  stripeErrorName,
  tierPricesCheck,
  type StripeReader,
} from './stripe';
import { parseEnvText, TIER_PRICE_VARS } from './tiers';

export const KEY_ENV = 'STRIPE_LAUNCHCHECK_KEY';
const DRIFT_TARGET = DRIFT_TARGETS.find((t) => t.name === 'production')!;

/** A Stripe error's message can quote part of the key: report its type and code instead. */
function guarded(check: Check): Check {
  return {
    name: check.name,
    async run() {
      try {
        return await check.run();
      } catch (err) {
        if (err instanceof DriftError) return fail(err.message);
        return fail(
          `Stripe call failed (${stripeErrorName(err)}); the key needs read access to it`,
        );
      }
    },
  };
}

/** The webhook drift check (webhookDrift.ts) against the live account only. */
export function webhookDriftCheck(
  key: string,
  listEndpoints: (key: string) => Promise<readonly DriftEndpoint[]>,
  apiVersion: string,
): Check {
  return guarded({
    name: 'M2a live webhook endpoints match stripeWebhooks.ts',
    async run() {
      const problems = await checkTarget(DRIFT_TARGET, key, listEndpoints, apiVersion);
      return problems.length
        ? fail(
            `${problems.join('; ')}. Fix the endpoint in the Stripe Dashboard (Developers -> Webhooks), ` +
              `M2 (a, d) in ${RUNBOOK}`,
          )
        : pass('both live endpoints match src/stripeWebhooks.ts');
    },
  });
}

/** Tier price ids: the deployed runtime env when the gcp group read it, else the committed file. */
export function priceSource(state: LaunchState, readPricesEnv: () => string) {
  const deployed = state.deployedPrices ?? {};
  if (TIER_PRICE_VARS.every((k) => deployed[k]))
    return { env: deployed, source: 'the deployed runtime env' };
  return { env: parseEnvText(readPricesEnv()), source: 'scripts/stripe-prices.env' };
}

export type StripeDeps = {
  env: Readonly<Record<string, string | undefined>>;
  spec: ProjectSpec;
  state: LaunchState;
  createStripe: (key: string) => StripeReader;
  listEndpoints: (key: string) => Promise<readonly DriftEndpoint[]>;
  apiVersion: () => string;
  readPricesEnv: () => string;
  legacyPrices: readonly string[];
};

export function stripeGroup(deps: StripeDeps): Group {
  return {
    name: 'stripe',
    async prepare() {
      if (!deps.spec.production)
        return { skip: `live Stripe checks are production only (not ${deps.spec.id})` };
      const key = deps.env[KEY_ENV];
      const driftKey = deps.env[DRIFT_TARGET.keyEnv];
      if (!key && !driftKey) return { skip: `${KEY_ENV} (rk_live_, read-only) is not set` };
      const keyChecks = ['M2b Customer Portal', 'C7b legacy subscriptions', 'C2 tier prices'];
      let checks: Check[];
      const refused = key ? keyProblem(key) : `${KEY_ENV} is not set`;
      if (refused) {
        const result = key ? fail(refused) : skip(refused);
        checks = keyChecks.map((name) => ({ name, run: async () => result }));
      } else {
        const stripe = deps.createStripe(key!);
        checks = [
          portalCheck(stripe),
          legacySubscriptionsCheck(stripe, deps.legacyPrices),
          tierPricesCheck(stripe, () => priceSource(deps.state, deps.readPricesEnv)),
        ].map(guarded);
      }
      checks.push(
        driftKey
          ? webhookDriftCheck(driftKey, deps.listEndpoints, deps.apiVersion())
          : {
              name: 'M2a live webhook endpoints match stripeWebhooks.ts',
              run: async () => skip(`${DRIFT_TARGET.keyEnv} is not set`),
            },
      );
      return { checks, secrets: [key, driftKey].filter((s): s is string => Boolean(s)) };
    },
  };
}
