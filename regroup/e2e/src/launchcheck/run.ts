import { execFile } from 'child_process';
import { promises as dns } from 'dns';
import * as fs from 'fs';
import * as path from 'path';
import Stripe from 'stripe';
import { pinnedStripeApiVersion } from '../launchConfig';
import { formatReport, redact, type Exec } from '../preflight/checks';
import type { FetchLike } from './gcp/api';
import { gcpGroup, repoReader } from './gcp/index';
import type { LaunchState } from './gcp/runtime';
import { parseArgs, runGroups } from './groups';
import { httpGroup } from './http';
import { LEGACY_PRICE_IDS, PROJECTS, REGROUP_DIR } from './projects';
import { sentryGroup } from './sentry';
import type { StripeReader } from './stripe';
import { stripeGroup } from './stripeGroup';

// Usage: npm run launch:check -- [--project phoenix-cleanhouse|regroup-e2e] [--only gcp,http,stripe,sentry] [--json]
// Read-only against every system it touches. Exits 1 when any check fails; a SKIP never fails.

const exec: Exec = (cmd, args) =>
  new Promise((resolve) => {
    execFile(
      cmd,
      [...args],
      { timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const code = (err as NodeJS.ErrnoException | null)?.code;
        resolve({
          code: !err ? 0 : code === 'ENOENT' ? 127 : typeof code === 'number' ? code : 1,
          stdout: String(stdout),
          stderr: String(stderr),
        });
      },
    );
  });

const fetchImpl: FetchLike = (url, init) =>
  fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });

function createStripe(key: string): StripeReader {
  return new Stripe(key, {
    apiVersion: pinnedStripeApiVersion() as Stripe.LatestApiVersion,
    timeout: 20_000,
    maxNetworkRetries: 1,
  }) as unknown as StripeReader;
}

async function listEndpoints(key: string) {
  const stripe = new Stripe(key, {
    apiVersion: pinnedStripeApiVersion() as Stripe.LatestApiVersion,
  });
  const page = await stripe.webhookEndpoints.list({ limit: 100 });
  if (page.has_more) throw new Error('more than 100 webhook endpoints; refusing to guess');
  return page.data;
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2), Object.keys(PROJECTS));
  const spec = PROJECTS[args.project];
  const state: LaunchState = {};
  const repo = repoReader(fs);
  const report = await runGroups(
    [
      gcpGroup({ exec, fetch: fetchImpl, spec, repo, state }),
      httpGroup({ exec, fetch: fetchImpl, resolveTxt: (name) => dns.resolveTxt(name), spec }),
      stripeGroup({
        env: process.env,
        spec,
        state,
        createStripe,
        listEndpoints,
        apiVersion: pinnedStripeApiVersion,
        readPricesEnv: () =>
          fs.readFileSync(path.join(REGROUP_DIR, 'scripts', 'stripe-prices.env'), 'utf8'),
        legacyPrices: LEGACY_PRICE_IDS,
      }),
      sentryGroup(process.env, fetchImpl),
    ],
    args.only,
  );
  const title = `launch:check ${spec.id}`;
  console.log(
    args.json
      ? JSON.stringify({ project: spec.id, ...report }, null, 2)
      : formatReport(report, title),
  );
  return report.ok ? 0 : 1;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: Error) => {
    console.error(`launch:check could not run: ${redact(err.message)}`);
    process.exitCode = 1;
  },
);
