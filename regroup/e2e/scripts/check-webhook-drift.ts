import * as fs from 'fs';
import Stripe from 'stripe';
import { pinnedStripeApiVersion } from '../src/launchConfig';
import { DRIFT_TARGETS, DriftError, runDriftCheck, type DriftEndpoint } from '../src/webhookDrift';

// Usage: STRIPE_WEBHOOK_READ_KEY_STAGING=rk_test_… STRIPE_WEBHOOK_READ_KEY_PRODUCTION=rk_live_… \
//   npm run webhooks:drift
// Read-only: lists each account's webhook endpoints and compares them with
// src/stripeWebhooks.ts. Exits 1 on any difference or unset key. Prints no key.

async function listEndpoints(key: string, apiVersion: string): Promise<readonly DriftEndpoint[]> {
  const stripe = new Stripe(key, { apiVersion: apiVersion as Stripe.LatestApiVersion });
  const page = await stripe.webhookEndpoints.list({ limit: 100 });
  if (page.has_more) throw new DriftError('more than 100 webhook endpoints; refusing to guess');
  return page.data;
}

async function main(): Promise<number> {
  const apiVersion = pinnedStripeApiVersion();
  const { ok, problems } = await runDriftCheck(
    process.env,
    () => (key) => listEndpoints(key, apiVersion),
    apiVersion,
  );

  const lines = [
    ...ok.map((name) => `OK    ${name}: both endpoints match src/stripeWebhooks.ts`),
    ...problems.map((problem) => `DRIFT ${problem}`),
  ];
  console.log(lines.join('\n'));
  if (problems.length > 0) {
    console.log(
      '\nFix an endpoint in the Stripe Dashboard (Developers → Webhooks → the endpoint → ' +
        'Update details → Select events), which keeps its signing secret. For staging, ' +
        '`npm run e2e:stripe-setup` reports the same differences.',
    );
  }

  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const verdict = problems.length === 0 ? 'No drift' : `${problems.length} problem(s)`;
    const checked = DRIFT_TARGETS.map((t) => t.name).join(', ');
    fs.appendFileSync(
      summary,
      `### Stripe webhook drift: ${verdict}\n\nChecked: ${checked}\n\n` +
        `\`\`\`\n${lines.join('\n')}\n\`\`\`\n`,
    );
  }
  return problems.length === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err: Error) => {
    console.error(`webhook drift check failed to run: ${err.message}`);
    process.exit(1);
  },
);
