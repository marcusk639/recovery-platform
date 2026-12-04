import type Stripe from 'stripe';
import { CONNECT_EVENTS, PLATFORM_EVENTS, type Kind } from './stripeWebhooks';

/**
 * Compares the webhook endpoints Stripe actually holds with the spec in
 * stripeWebhooks.ts, which stripeWebhookEvents.test.ts keeps equal to the
 * handler's event types. The spec can be right while an account's endpoints lag
 * behind it (staging missed three events for a week); only a read of each
 * account catches that. Read-only: it lists endpoints and changes nothing.
 */

export type DriftEndpoint = Pick<
  Stripe.WebhookEndpoint,
  'id' | 'url' | 'status' | 'enabled_events' | 'api_version' | 'application'
>;

export type DriftTarget = {
  name: string;
  /** Environment variable (a GitHub secret in CI) holding this account's read key. */
  keyEnv: string;
  /** Allowed key prefixes: production takes only a restricted key. */
  keyPrefixes: readonly string[];
  platformUrl: string;
  connectUrl: string;
};

export const DRIFT_TARGETS: readonly DriftTarget[] = [
  {
    // The regroup-e2e sandbox (acct_1UUsyi44OQke4tKl), whose endpoints call staging.
    name: 'staging',
    keyEnv: 'STRIPE_WEBHOOK_READ_KEY_STAGING',
    keyPrefixes: ['rk_test_', 'sk_test_'],
    platformUrl: 'https://us-central1-regroup-e2e.cloudfunctions.net/stripeEvents',
    connectUrl: 'https://us-central1-regroup-e2e.cloudfunctions.net/handleStripeConnectWebhook',
  },
  {
    // Regroup's live account (acct_1GfryQKsstp3aqoP).
    name: 'production',
    keyEnv: 'STRIPE_WEBHOOK_READ_KEY_PRODUCTION',
    keyPrefixes: ['rk_live_'],
    platformUrl: 'https://us-central1-phoenix-cleanhouse.cloudfunctions.net/stripeEvents',
    connectUrl:
      'https://us-central1-phoenix-cleanhouse.cloudfunctions.net/handleStripeConnectWebhook',
  },
];

const EVENTS: Readonly<Record<Kind, readonly string[]>> = {
  platform: PLATFORM_EVENTS,
  connect: CONNECT_EVENTS,
};

/** An error this module raises on purpose; its message holds no key and is safe to print. */
export class DriftError extends Error {}

/** Throws, without repeating the key, unless it is a kind this target allows. */
export function assertReadKey(target: DriftTarget, key: string): void {
  if (!target.keyPrefixes.some((prefix) => key.startsWith(prefix))) {
    throw new DriftError(
      `${target.keyEnv} must be a ${target.keyPrefixes.join(' or ')} key ` +
        '(a restricted key needs only Webhook Endpoints: Read)',
    );
  }
}

/** Every way the endpoint at `spec.url` differs from the spec; empty when it matches. */
export function endpointProblems(
  endpoints: readonly DriftEndpoint[],
  spec: { kind: Kind; url: string },
  apiVersion: string,
): string[] {
  const enabled = endpoints.filter((e) => e.url === spec.url && e.status === 'enabled');
  if (enabled.length === 0) return [`${spec.kind}: no enabled endpoint at ${spec.url}`];
  if (enabled.length > 1) {
    const ids = enabled.map((e) => e.id).join(', ');
    return [`${spec.kind}: ${enabled.length} enabled endpoints (${ids}) at ${spec.url}`];
  }

  const endpoint = enabled[0];
  const label = `${spec.kind} ${endpoint.id}`;
  const problems: string[] = [];
  const have = new Set(endpoint.enabled_events);
  const want = new Set(EVENTS[spec.kind]);
  if (have.has('*')) {
    // Every event arrives, so nothing is missing; the handler gets types it ignores.
    problems.push(`${label}: extra: * (subscribes to every event)`);
  } else {
    const missing = [...want].filter((e) => !have.has(e)).sort();
    const extra = [...have].filter((e) => !want.has(e)).sort();
    if (missing.length > 0) problems.push(`${label}: missing: ${missing.join(', ')}`);
    if (extra.length > 0) problems.push(`${label}: extra: ${extra.join(', ')}`);
  }

  if (endpoint.api_version !== apiVersion) {
    const actual = endpoint.api_version ?? 'the account default';
    problems.push(`${label}: API version ${actual}, expected ${apiVersion}`);
  }

  // A Connect endpoint carries the platform's `application`; a platform one doesn't.
  const isConnect = Boolean(endpoint.application);
  if (isConnect !== (spec.kind === 'connect')) {
    const actual = isConnect ? 'Connect' : 'platform';
    const expected = spec.kind === 'connect' ? 'Connect' : 'platform';
    problems.push(`${label}: is a ${actual} endpoint; expected ${expected}`);
  }
  return problems;
}

/** Hosts our handlers deploy to; another enabled endpoint there would deliver events twice. */
const FUNCTIONS_HOST = /(^|\.)(cloudfunctions\.net|run\.app)$/;

function strayEndpoints(endpoints: readonly DriftEndpoint[], target: DriftTarget): string[] {
  const expected = new Set([target.platformUrl, target.connectUrl]);
  return endpoints
    .filter((e) => e.status === 'enabled' && !expected.has(e.url))
    .filter((e) => {
      try {
        return FUNCTIONS_HOST.test(new URL(e.url).hostname);
      } catch {
        return false;
      }
    })
    .map((e) => `${e.id}: another enabled endpoint on our functions, at ${e.url}`);
}

/**
 * Problems across both of a target's endpoints, plus any other enabled endpoint
 * aimed at Cloud Functions or Cloud Run, each prefixed with the target's name.
 * Third-party endpoints are left alone.
 */
export async function checkTarget(
  target: DriftTarget,
  key: string,
  listEndpoints: (key: string) => Promise<readonly DriftEndpoint[]>,
  apiVersion: string,
): Promise<string[]> {
  assertReadKey(target, key);
  const endpoints = await listEndpoints(key);
  return [
    ...endpointProblems(endpoints, { kind: 'platform', url: target.platformUrl }, apiVersion),
    ...endpointProblems(endpoints, { kind: 'connect', url: target.connectUrl }, apiVersion),
    ...strayEndpoints(endpoints, target),
  ].map((problem) => `${target.name}: ${problem}`);
}

export type DriftResult = { ok: string[]; problems: string[] };

/**
 * Checks every target. An unset key is a failure, not a skip: a check that
 * quietly stops running looks the same as one that passes.
 */
export async function runDriftCheck(
  env: Readonly<Record<string, string | undefined>>,
  makeLister: (target: DriftTarget) => (key: string) => Promise<readonly DriftEndpoint[]>,
  apiVersion: string,
): Promise<DriftResult> {
  const result: DriftResult = { ok: [], problems: [] };
  for (const target of DRIFT_TARGETS) {
    const key = env[target.keyEnv];
    if (!key) {
      result.problems.push(`${target.name}: ${target.keyEnv} is not set`);
      continue;
    }
    let problems: string[];
    try {
      problems = await checkTarget(target, key, makeLister(target), apiVersion);
    } catch (err) {
      // Only our own messages are printed. Any other error's message (a Stripe
      // error's especially) can quote part of the key, so it is named, not shown.
      if (err instanceof DriftError) {
        problems = [`${target.name}: ${err.message}`];
      } else {
        const e = err as { type?: string; code?: string; name?: string };
        const detail = e.type ?? e.code ?? e.name ?? 'unknown error';
        problems = [`${target.name}: couldn't list webhook endpoints (${detail})`];
      }
    }
    if (problems.length === 0) result.ok.push(target.name);
    else result.problems.push(...problems);
  }
  return result;
}
