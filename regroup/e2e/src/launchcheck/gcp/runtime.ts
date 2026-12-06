import { fail, pass, type Check } from '../../preflight/checks';
import { ENV_SAMPLE_FUNCTIONS, RUNBOOK } from '../projects';
import { TIER_PRICE_VARS } from '../tiers';
import type { Gcp } from './api';
import { shortName, type DeployedFunction } from './functions';

/** What a later group may reuse from the gcp group. */
export type LaunchState = { deployedPrices?: Record<string, string> };

/**
 * `required`: keys the deploy source ships (`undefined` = must be a price id, value unknown
 * here). `optional`: launch-config.json keys the deploy source does not ship, so the code's
 * default applies while unset; a set value must still match.
 */
export type ExpectedEnv = {
  required: Record<string, string | undefined>;
  optional: Record<string, string>;
};

/** Price values are named, not printed; other values are config, not secrets, and are shown. */
export function envProblems(
  expected: ExpectedEnv,
  actual: Readonly<Record<string, string>>,
): string[] {
  const problems: string[] = [];
  const all = { ...expected.optional, ...expected.required };
  for (const [key, want] of Object.entries(all)) {
    const have = actual[key];
    if (have === undefined) {
      if (key in expected.required) problems.push(`${key} unset`);
    } else if (want === undefined) {
      if (!/^price_[A-Za-z0-9]+$/.test(have)) problems.push(`${key} is not a price id`);
    } else if (have !== want) {
      problems.push(
        key.startsWith('STRIPE_PRICE_') ? `${key} differs` : `${key}=${have} (expected ${want})`,
      );
    }
  }
  return problems;
}

/** Runbook 6: the deployed runtime env carries launch-config.json, the tier prices and the flag. */
export function runtimeEnvCheck(
  load: () => Promise<DeployedFunction[]>,
  expected: () => ExpectedEnv,
  state: LaunchState,
): Check {
  return {
    name: '6 runtime env: launch config, 12 tier prices, TIER_BILLING_ENABLED=true',
    async run() {
      const e = expected();
      const want: ExpectedEnv = { ...e, required: { ...e.required, TIER_BILLING_ENABLED: 'true' } };
      const byName = new Map((await load()).map((f) => [shortName(f.name), f]));
      const problems: string[] = [];
      const defaulted = new Set<string>();
      for (const fn of ENV_SAMPLE_FUNCTIONS) {
        const f = byName.get(fn);
        if (!f) {
          problems.push(`${fn}: not deployed`);
          continue;
        }
        const env = f.serviceConfig?.environmentVariables ?? {};
        if (fn === ENV_SAMPLE_FUNCTIONS[0]) {
          state.deployedPrices = Object.fromEntries(
            TIER_PRICE_VARS.filter((k) => env[k]).map((k) => [k, env[k]]),
          );
        }
        Object.keys(want.optional)
          .filter((k) => env[k] === undefined)
          .forEach((k) => defaulted.add(k));
        const p = envProblems(want, env);
        if (p.length) problems.push(`${fn}: ${p.join(', ')}`);
      }
      return problems.length
        ? fail(
            `${problems.join('; ')}. Regenerate with npm run env:write -- --project <id> in regroup/functions ` +
              `and redeploy the functions (Phase 3 "Runtime config" in ${RUNBOOK})`,
          )
        : pass(
            `${ENV_SAMPLE_FUNCTIONS.join(', ')} carry all ${Object.keys(want.required).length} required values` +
              (defaulted.size
                ? `; unset, so the code default applies: ${[...defaulted].sort().join(', ')}`
                : ''),
          );
    },
  };
}

type SecretVersion = { name: string; state?: string };

/** Runbook C3: each bound secret is `latest` or the newest ENABLED version (metadata only). */
export function secretVersionsCheck(gcp: Gcp, load: () => Promise<DeployedFunction[]>): Check {
  return {
    name: 'C3 bound secret versions are latest or the newest ENABLED',
    async run() {
      const newest = new Map<string, Promise<number | undefined>>();
      const newestOf = (secret: string) => {
        if (!newest.has(secret)) {
          const url = `https://secretmanager.googleapis.com/v1/projects/${gcp.project}/secrets/${secret}/versions?filter=${encodeURIComponent('state:ENABLED')}`;
          newest.set(
            secret,
            gcp.list<SecretVersion>(url, 'versions').then((vs) => {
              const nums = vs
                .filter((v) => v.state === 'ENABLED')
                .map((v) => Number(shortName(v.name)));
              return nums.length ? Math.max(...nums) : undefined;
            }),
          );
        }
        return newest.get(secret)!;
      };
      const stale = new Map<string, string[]>();
      let bindings = 0;
      for (const f of await load()) {
        for (const s of f.serviceConfig?.secretEnvironmentVariables ?? []) {
          bindings++;
          if (!s.version || s.version === 'latest') continue;
          const top = await newestOf(s.secret);
          if (top !== undefined && Number(s.version) === top) continue;
          const key = `${s.secret} (newest enabled ${top ?? 'none'})`;
          stale.set(key, [...(stale.get(key) ?? []), `${shortName(f.name)}@${s.version}`]);
        }
      }
      if (stale.size) {
        const lines = [...stale.entries()].map(([k, fns]) => `${k}: ${fns.join(', ')}`);
        return fail(
          `${lines.join('; ')}. Redeploy those functions so they bind the newest version (go-live C3, ${RUNBOOK})`,
        );
      }
      return pass(`${bindings} secret bindings, all latest or the newest enabled version`);
    },
  };
}
