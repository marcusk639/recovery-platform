#!/usr/bin/env node
/**
 * Fill homegroups/functions/.secret.local (gitignored, mode 0600), where the
 * functions emulator reads every secret the functions declare, so nothing is
 * fetched from Secret Manager and no live value reaches the emulator.
 *
 * Stripe comes from the Homegroups App sandbox through the Stripe CLI profile
 * `homegroups` (`--project-name homegroups`; already logged in):
 *   - STRIPE_PRODUCT_ID_*: the products of the prices with lookup keys
 *     homegroups_group_yearly / _intergroup_a_yearly / _intergroup_b_yearly
 *     (refused if any comes back livemode).
 *   - STRIPE_WEBHOOK_SECRET and STRIPE_CONNECT_WEBHOOK_SECRET: the
 *     `stripe listen --print-secret` signing secret (one secret serves both
 *     --forward-to and --forward-connect-to). Always replaced, never kept.
 *   - STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY: the CLI profile is OAuth-only
 *     and exposes no API key, so these come from HOMEGROUPS_E2E_STRIPE_SECRET_KEY
 *     / HOMEGROUPS_E2E_STRIPE_PUBLISHABLE_KEY, else a test key already in the
 *     file, else STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY in homegroups-e2e
 *     Secret Manager (read with gcloud; HG_E2E_SKIP_STAGING=1 skips it), else a
 *     placeholder (Stripe callables then fail; the rest works). Only
 *     sk_test_/rk_test_ and pk_test_ are accepted; live keys are refused.
 * Everything else gets an emulator placeholder. No value is ever printed.
 *
 *   cd homegroups/functions && npm run emulator:secrets
 *   HG_E2E_SKIP_STRIPE=1 npm run emulator:secrets   # no Stripe CLI: placeholders
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const s = require('./secrets');

const SECRET_FILE = path.resolve(__dirname, '../../.secret.local');
const STRIPE_PROFILE = ['--project-name', 'homegroups'];
const RECOVERY_API_EMULATOR = 'http://127.0.0.1:5002/demo-recovery-api/us-central1';
// Staging's Secret Manager, the third source for the sandbox API keys.
const STAGING_PROJECT = 'homegroups-e2e';
const ADMIN_SHIM = path.resolve(__dirname, 'emulator-admin-shim.js');
if (/\s/.test(ADMIN_SHIM))
  throw new Error(
    `The checkout path has whitespace, which NODE_OPTIONS cannot carry: ${ADMIN_SHIM}`,
  );

function stripe(args) {
  const res = spawnSync('stripe', [...args, ...STRIPE_PROFILE], { encoding: 'utf8' });
  if (res.error || res.status !== 0) {
    throw new Error(
      `\`stripe ${args[0]} ${args[1] || ''}\` failed (${
        res.error ? res.error.message : `exit ${res.status}`
      }). ` +
        'Install the Stripe CLI and check the homegroups profile, or set HG_E2E_SKIP_STRIPE=1.',
    );
  }
  return res.stdout;
}

/**
 * A secret's latest value in the staging project (read-only), or undefined
 * when gcloud is missing, signed out, denied, or the secret does not exist.
 * The value is returned to the caller only, never printed.
 */
function stagingSecret(name) {
  if (process.env.HG_E2E_SKIP_STAGING === '1') return undefined;
  const res = spawnSync(
    'gcloud',
    ['secrets', 'versions', 'access', 'latest', `--secret=${name}`, `--project=${STAGING_PROJECT}`],
    { encoding: 'utf8', timeout: 30_000, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  return res.status === 0 ? res.stdout.trim() : undefined;
}

/** Stripe values resolved from the sandbox, or placeholders when skipped. */
function sandboxValues() {
  if (process.env.HG_E2E_SKIP_STRIPE === '1') {
    console.warn('⚠ HG_E2E_SKIP_STRIPE=1: Stripe product ids and webhook secret are placeholders.');
    return {
      STRIPE_PRODUCT_ID_GROUP: 'prod_placeholder_group',
      STRIPE_PRODUCT_ID_INTERGROUP_A: 'prod_placeholder_intergroup_a',
      STRIPE_PRODUCT_ID_INTERGROUP_B: 'prod_placeholder_intergroup_b',
      STRIPE_WEBHOOK_SECRET: 'whsec_placeholder',
      STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_placeholder',
    };
  }
  const lookupArgs = Object.keys(s.LOOKUP_KEYS).flatMap((k) => ['-d', `lookup_keys[]=${k}`]);
  const out = stripe(['get', '/v1/prices', ...lookupArgs]);
  const prices = JSON.parse(out.slice(out.indexOf('{'))).data;
  const productIds = s.productIdsFromPrices(prices);

  const webhookSecret = stripe(['listen', '--print-secret']).trim();
  s.assertWebhookSecret(webhookSecret);
  return {
    ...productIds,
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_CONNECT_WEBHOOK_SECRET: webhookSecret,
  };
}

function main() {
  const existingText = fs.existsSync(SECRET_FILE) ? fs.readFileSync(SECRET_FILE, 'utf8') : '';
  const existing = s.parseSecretFile(existingText);
  // utils/stripe.ts switches to the STRIPE_TEST_* names when
  // STRIPE_TEST_SECRET_KEY is set, which would bypass every value written here.
  const testNames = Object.keys(existing).filter((name) => name.startsWith('STRIPE_TEST_'));
  if (testNames.length > 0) {
    throw new Error(
      `Remove ${testNames.join(', ')} from functions/.secret.local; this script writes STRIPE_*.`,
    );
  }

  const secretKey = s.pickStripeKey({
    kind: 'secret',
    envValue: process.env.HOMEGROUPS_E2E_STRIPE_SECRET_KEY,
    existingValue: existing.STRIPE_SECRET_KEY,
    fetchStaging: () => stagingSecret('STRIPE_SECRET_KEY'),
  });
  const publishableKey = s.pickStripeKey({
    kind: 'publishable',
    envValue: process.env.HOMEGROUPS_E2E_STRIPE_PUBLISHABLE_KEY,
    existingValue: existing.STRIPE_PUBLISHABLE_KEY,
    fetchStaging: () => stagingSecret('STRIPE_PUBLISHABLE_KEY'),
  });
  for (const picked of [secretKey, publishableKey]) {
    if (picked.note) console.warn(`⚠ Not using the staging value: ${picked.note}`);
  }

  const updates = {
    STRIPE_SECRET_KEY: secretKey.value,
    STRIPE_PUBLISHABLE_KEY: publishableKey.value,
    ...sandboxValues(),
    SENDGRID_API_KEY: 'SG.emulator-placeholder',
    RATS_API_KEY: 'emulator-rats-api-key',
    GOOGLE_MAPS_API_KEY: 'emulator-maps-placeholder',
    // findMeetings asks recovery-api's directory; point it at a local
    // recovery-api emulator (scripts/test-prep.sh's key). When none runs, the
    // call is refused at once and findMeetings returns Homegroups' own meetings.
    RECOVERY_PLATFORM_API_KEY: 'local-emulator-directory-key',
    RECOVERY_API_BASE_URL: RECOVERY_API_EMULATOR,
    // Not a secret: the emulator passes every line here to its function
    // workers' env, which is the only way to preload into them alone. See
    // emulator-admin-shim.js (restores admin.firestore.FieldValue there).
    NODE_OPTIONS: `--require=${ADMIN_SHIM}`,
  };
  fs.writeFileSync(SECRET_FILE, s.mergeSecretFile(existingText, updates), { mode: 0o600 });
  fs.chmodSync(SECRET_FILE, 0o600);

  console.log(
    `✓ Wrote ${Object.keys(updates).length} values to functions/.secret.local (values not shown).`,
  );
  console.log(
    `  STRIPE_SECRET_KEY: ${secretKey.source}; STRIPE_PUBLISHABLE_KEY: ${publishableKey.source}`,
  );
  if (secretKey.source === 'placeholder') {
    console.warn(
      '⚠ No sandbox secret key: set HOMEGROUPS_E2E_STRIPE_SECRET_KEY (sk_test_/rk_test_ of the Homegroups App ' +
        'sandbox), or put it in homegroups-e2e Secret Manager as STRIPE_SECRET_KEY, and rerun; until then ' +
        'Stripe callables (prices, checkout, subscriptions) fail.',
    );
  }
}

try {
  main();
} catch (error) {
  console.error(`✗ emulator:secrets: ${error.message}`);
  process.exit(1);
}
