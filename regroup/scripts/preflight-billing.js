#!/usr/bin/env node
/**
 * Billing preflight — fails a functions deploy loudly if the Stripe billing
 * config Firebase will actually ship is incomplete, instead of shipping a
 * subscribe/webhook flow that 500s in production (RG-P0-1).
 *
 * Wired into firebase.json functions.predeploy. Run manually:
 *   node scripts/preflight-billing.js            # from regroup/
 *   node scripts/preflight-billing.js --strict    # also fail on warnings
 *
 * TWO DISTINCT MECHANISMS (see functions/src/config.ts + functions/.env.example):
 *
 *   [CONFIG] — non-secret deploy config in functions/.env and
 *             functions/.env.<projectId>. These files ARE bundled into the
 *             deploy. .env.local is EMULATOR-ONLY and is NOT deployed, so it is
 *             deliberately excluded here. The deploying shell's process.env is
 *             also NOT shipped, so it is NOT consulted. What blocks: see
 *             ENFORCEMENT.
 *
 *   [SECRET] — Stripe secret/webhook keys defined via defineSecret() and bound
 *             with { secrets: [...] }. These live in Firebase Secret Manager,
 *             set via `firebase functions:secrets:set NAME`, NOT in any .env
 *             file. Verified via a Secret Manager existence check whose value
 *             output is discarded. Best-effort: WARN (not fail) if it can't be
 *             confirmed, so a CLI/auth quirk never false-fails a healthy deploy
 *             (use --strict to make unconfirmed secrets fatal).
 *
 * ENFORCEMENT — each CONFIG check blocks whenever what it guards ships
 * (configFindings below):
 *   - TIER_BILLING_ENABLED must be written out, "true" or "false"; absent
 *     (a stale file) → FATAL, since it would ship with every checkout refused.
 *   - CONNECT_BASE_URL missing, STRIPE_API_VERSION diverging from the pin, or
 *     an unreadable pin → FATAL with the flag on or off (rent and Connect use
 *     them too).
 *   - tier price vars missing → FATAL when TIER_BILLING_ENABLED=true (the
 *     go-live state; shipping it incomplete is RG-P0-1), a loud WARNING when it
 *     is "false", so an unrelated functions deploy is not blocked pre-launch.
 *   - --strict → enforce regardless (a go-live readiness check; also makes
 *     unconfirmed secrets fatal).
 *
 * The wired predeploy (firebase.json) passes NO --strict, and deliberately so.
 * Under --strict every warning is fatal, and two warnings fire on healthy
 * deploys: the informational "TIER_BILLING_ENABLED is false" line on any
 * pre-go-live deploy, and any [SECRET] that `firebase functions:secrets:access`
 * cannot confirm — which needs secretmanager.versions.access, an IAM permission
 * a deployer does not otherwise require. Wiring --strict into the predeploy
 * would therefore block legitimate deploys on a permission the deploy itself
 * does not need. Run it by hand as a readiness check instead. Nothing in this
 * script should claim a gate blocks unless it blocks without --strict.
 *
 * The CONFIG price-ID var names mirror priceEnvVar/annualPriceEnvVar in
 * functions/src/config.ts (SUBSCRIPTION_TIERS). Keep the two in sync.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { refuseStaleDeployConfig } = require('./committed-deploy-config');

const REGROUP_DIR = path.join(__dirname, '..');
const FUNCTIONS_DIR = path.join(REGROUP_DIR, 'functions');

// GCP project-id grammar. Also rejects anything with path separators / `..`,
// since projectId is interpolated into a filename below (defense-in-depth —
// the sources are operator-controlled, but a malformed value should degrade to
// "unresolved", not read an arbitrary file).
function validProjectId(id) {
  return typeof id === 'string' && /^[a-z][a-z0-9-]{4,29}$/.test(id);
}

function resolveProjectId() {
  const candidate =
    process.env.GCLOUD_PROJECT ||
    process.env.FIREBASE_PROJECT ||
    (() => {
      try {
        const rc = JSON.parse(fs.readFileSync(path.join(REGROUP_DIR, '.firebaserc'), 'utf8'));
        return rc.projects && rc.projects.default;
      } catch {
        return undefined;
      }
    })();
  return validProjectId(candidate) ? candidate : undefined;
}

// Parse a .env file the way firebase's dotenv loader does: tolerate an optional
// `export ` prefix, surrounding quotes, and a trailing `# comment` on unquoted
// values. Quoted values are taken verbatim (a `#` inside quotes is literal).
function parseEnvFile(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([\w.-]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const key = m[1];
    let val = m[2].trim();
    if (val[0] === '"' || val[0] === "'") {
      // Quoted: take content up to the matching close quote; ignore any trailing
      // ` # comment`. A `#` inside the quotes stays literal.
      const end = val.indexOf(val[0], 1);
      val = end === -1 ? val.slice(1) : val.slice(1, end);
    } else {
      // Unquoted: strip a trailing ` # comment`.
      const hash = val.indexOf(' #');
      if (hash !== -1) val = val.slice(0, hash).trim();
    }
    out[key] = val;
  }
  return out;
}

// Load ONLY what firebase deploys: functions/.env first, then the
// project-specific functions/.env.<projectId> overriding it. Deterministic
// order (not directory-listing order). Excludes .env.local (emulator-only) and
// .env.example (template). Does NOT overlay process.env — the deploying shell's
// environment is not shipped and must not satisfy a deploy-config check.
function loadDeployConfig(projectId) {
  const candidates = ['.env'];
  if (projectId) candidates.push(`.env.${projectId}`);
  const env = {};
  const files = [];
  for (const name of candidates) {
    const p = path.join(FUNCTIONS_DIR, name);
    if (fs.existsSync(p)) {
      Object.assign(env, parseEnvFile(p));
      files.push(name);
    }
  }
  return { env, files };
}

const TIER_PRICE_VARS = [
  'STRIPE_PRICE_TRAD_STARTER',
  'STRIPE_PRICE_TRAD_PROFESSIONAL',
  'STRIPE_PRICE_TRAD_ENTERPRISE',
  'STRIPE_PRICE_OXFORD_STANDARD',
  'STRIPE_PRICE_OXFORD_PLUS',
  'STRIPE_PRICE_OXFORD_NETWORK',
];
const ANNUAL_PRICE_VARS = TIER_PRICE_VARS.map((v) => `${v}_ANNUAL`);

// [CONFIG] — must be present in the deployed .env files. Hard fail if missing.
const CONFIG_REQUIRED = [
  'STRIPE_API_VERSION',
  // Legacy price IDs removed 2026-09-29: Regroup launches on the six-tier model
  // only. The tier path resolves prices via resolveTierPriceId() and never reads
  // these (verified: createTierSubscription -> api/stripe.ts:123; planId writes at
  // callable/subscriptions.ts:264,325 take that resolved price). The earlier note
  // here claiming the tier path seeded planId from them was inaccurate.
  //
  // The legacy FUNCTIONS in api/stripe.ts still reference process.env for these
  // and will now resolve undefined: createSubscription:84, createItemsFromMetadata:137,
  // reactivateSubscription:197-199, initializeSubscription:334/347. They are
  // unreachable while TIER_BILLING_ENABLED=true, EXCEPT reactivateSubscription,
  // which is exposed via the reactivateOperatorSubscription callable — audit that
  // before relying on this removal.
  ...TIER_PRICE_VARS,
  ...ANNUAL_PRICE_VARS,
  // Stripe Connect onboarding return/refresh origin (the /connect Hosting
  // rewrite prefix in web/firebase.json). connectBaseUrl() throws when it is
  // unset, so without it no house can connect a bank account to collect rent
  // (functions/src/util/connectUrls.ts).
  'CONNECT_BASE_URL',
];

// [SECRET] — defineSecret() vars in Firebase Secret Manager, NOT .env files.
const SECRET_NAMES = [
  'STRIPE_SECRET_KEY',
  'STRIPE_CLIENT_ID',
  'STRIPE_WEBHOOK_SECRET',
  'STRIPE_CONNECT_WEBHOOK_SECRET',
  // Test-mode signing secrets. One each, NOT both on both functions:
  // STRIPE_TEST_WEBHOOK_SECRET is bound only on stripeWebhook and
  // STRIPE_CONNECT_TEST_WEBHOOK_SECRET only on handleStripeConnectWebhook
  // (functions/src/webhooks/stripeWebhook.ts). That asymmetry is correct —
  // webhookSecretCandidates('platform') reads only the platform pair and
  // ('connect') only the Connect pair, so a cross-binding would be dead weight.
  // Asserted by the `secrets:` tests in
  // functions/src/__tests__/webhooks/stripeWebhook.test.ts.
  //
  // A missing one does NOT fail this preflight: every [SECRET] finding below is a
  // warning unless --strict is passed, and the wired predeploy passes no --strict
  // (firebase.json). It degrades at runtime instead — the function falls back to
  // the one remaining candidate, which still verifies its own mode's events, so
  // the loss is diagnostic rather than functional. Run
  // `node scripts/preflight-billing.js --strict` as a go-live readiness check to
  // make it fatal.
  //
  // Separately, do not assume `firebase deploy` itself hard-fails on a missing
  // BOUND secret: newer firebase-tools may prompt interactively for a value
  // instead, which in a non-interactive CI run is its own failure mode. UNVERIFIED
  // here — not tested against the pinned CLI — so treat it as a reason not to rely
  // on the deploy as a backstop, rather than as a documented behaviour.
  'STRIPE_TEST_WEBHOOK_SECRET',
  'STRIPE_CONNECT_TEST_WEBHOOK_SECRET',
  // The remaining secrets bound by deployed functions (functions/src/config.ts).
  // Not billing secrets; checked here because every bound secret must exist for
  // its function to deploy and run. Same warn-only treatment as above (an error
  // only under --strict); what the deploy itself does with a missing bound
  // secret is unverified (see above). SENDGRID_API_KEY is also bound on the
  // platform webhook (stripeEvents).
  'SENDGRID_API_KEY',
  'GOOGLE_MAPS_API_KEY',
  'RECOVERY_PLATFORM_API_KEY',
];

// The API version this service is written against, read out of the source of
// truth rather than copied. functions/src/util/stripeApiVersion.ts lets a
// deployed STRIPE_API_VERSION override the pin, and that override now applies to
// every Stripe client, so a present-but-divergent value changes the shape of the
// objects Stripe returns to every OUTBOUND call service-wide, while passing a
// mere presence check. It does NOT change inbound webhook payload shapes — those
// come from the API version set on the endpoint in the Stripe Dashboard, as
// functions/src/util/stripeApiVersion.ts explains.
//
// Parsed textually because this is a plain Node script with no TS build step.
// A parse failure is reported, never swallowed: returning null silently and
// skipping the comparison meant renaming PINNED_API_VERSION, or switching it to
// a template literal, disabled this gate with no signal at all.
function readPinnedApiVersion() {
  const pinFile = path.join(__dirname, '..', 'functions', 'src', 'util', 'stripeApiVersion.ts');
  let src;
  try {
    src = fs.readFileSync(pinFile, 'utf8');
  } catch (err) {
    return {
      version: null,
      problem:
        `could not read ${path.relative(path.join(__dirname, '..'), pinFile)} ` +
        `(${err.code || err.message})`,
    };
  }
  const m = src.match(/PINNED_API_VERSION\s*=\s*["']([^"']+)["']/);
  if (!m) {
    return {
      version: null,
      problem:
        `no PINNED_API_VERSION = '<version>' assignment found in ` +
        `${path.relative(path.join(__dirname, '..'), pinFile)} — it was probably ` +
        `renamed or changed to a template literal. Until this parses, the ` +
        `STRIPE_API_VERSION divergence gate below cannot run at all.`,
    };
  }
  return { version: m[1], problem: null };
}
const { version: EXPECTED_API_VERSION, problem: API_VERSION_PIN_PROBLEM } = readPinnedApiVersion();

// Existence check via `firebase functions:secrets:access` with all output
// discarded (the value never reaches a log). Returns 'ok' | 'missing' |
// 'unavailable' (CLI absent / not authed / no project — treated as a warning).
function checkSecret(name, projectId) {
  if (!projectId) return 'unavailable';
  // No shell — args are passed directly, so a projectId/name can't inject.
  // Bounded timeout so a hung/slow CLI can't stall the deploy (a timeout sets
  // r.error → 'unavailable' → warn, never a hard block).
  const r = spawnSync(
    'firebase',
    ['functions:secrets:access', `${name}@latest`, '--project', projectId],
    { stdio: 'ignore', timeout: 20000 },
  );
  if (r.error) return 'unavailable'; // firebase not on PATH, or timed out
  return r.status === 0 ? 'ok' : 'missing';
}

// [CONFIG] that applies whatever the billing flag says: Connect onboarding
// (rent collection) calls connectBaseUrl(), which throws when it is unset.
const ALWAYS_REQUIRED = ['CONNECT_BASE_URL'];
// [CONFIG] that only tier checkout reads: required once TIER_BILLING_ENABLED=true.
const BILLING_REQUIRED = CONFIG_REQUIRED.filter((k) => !ALWAYS_REQUIRED.includes(k));

/**
 * What the deployed config means for this deploy: { errors, warnings }. Pure, so
 * the gates are testable (functions/src/__tests__/deployConfig.test.ts).
 *
 * A check blocks whenever what it guards ships, not only once billing is on:
 * - TIER_BILLING_ENABLED must be written out, "true" or "false". A file without
 *   it (a stale functions/.env.<project>) used to deploy clean with every
 *   checkout refused; now the deploy says so and stops.
 * - CONNECT_BASE_URL and the STRIPE_API_VERSION pin apply to every deploy (rent
 *   and Connect use them too), so a missing URL, a divergent version or an
 *   unreadable pin blocks with the flag on or off.
 * - The tier price vars apply only when TIER_BILLING_ENABLED=true (or --strict);
 *   with an explicit "false" they are a warning.
 */
function configFindings(env, { strict = false, expectedApiVersion, pinProblem } = {}) {
  const errors = [];
  const warnings = [];
  const missing = (k) => !env[k] || env[k].trim() === '';
  const flag = (env.TIER_BILLING_ENABLED || '').trim();
  const billingEnabled = flag === 'true';

  if (flag !== 'true' && flag !== 'false') {
    errors.push(
      `TIER_BILLING_ENABLED is ${flag ? `"${flag}"` : 'not set'} in the deployed config. ` +
        'Write it out as "true" (tier checkout on) or "false" (checkout refused until ' +
        'go-live): a config without it is usually a stale file, and would ship with every ' +
        'new checkout and reactivation refused (failed-precondition).',
    );
  } else if (!billingEnabled) {
    warnings.push(
      'TIER_BILLING_ENABLED is "false" in the deployed config — tier billing is NOT ' +
        'live: every NEW checkout and reactivation is refused (failed-precondition, ' +
        '"New subscriptions are not available right now"; there is no legacy fallback), ' +
        'and missing tier price vars are a warning, not a deploy blocker (pass --strict, ' +
        'or set TIER_BILLING_ENABLED=true, to enforce).',
    );
  }

  // STRIPE_API_VERSION: presence alone is not enough. The override reaches every
  // Stripe client (rent included), so a present-but-divergent value silently
  // changes the shape of the objects Stripe returns to every outbound call
  // service-wide. Nothing downstream validates the cast to
  // Stripe.LatestApiVersion at runtime, so it blocks with the flag on or off. The
  // pin must parse before that can be checked, so a parse failure blocks too.
  if (pinProblem) {
    errors.push(
      `cannot read the pinned Stripe API version: ${pinProblem} ` +
        'STRIPE_API_VERSION in the deployed config is therefore UNCHECKED.',
    );
  }
  const deployedApiVersion = (env.STRIPE_API_VERSION || '').trim();
  if (expectedApiVersion && deployedApiVersion && deployedApiVersion !== expectedApiVersion) {
    errors.push(
      `STRIPE_API_VERSION is "${deployedApiVersion}" but this service is written ` +
        `against "${expectedApiVersion}" (PINNED_API_VERSION in ` +
        'functions/src/util/stripeApiVersion.ts). The deployed value overrides the ' +
        'pin for every Stripe client, changing the shape of the objects Stripe ' +
        'returns to outbound calls. (It does NOT change inbound webhook payload ' +
        'shapes — those follow the API version set on the endpoint in the Stripe ' +
        'Dashboard, which is a separate manual check.) Align them, or bump the pin ' +
        'deliberately with its own verification.',
    );
  }

  const missingAlways = ALWAYS_REQUIRED.filter(missing);
  if (missingAlways.length) {
    errors.push(
      `required [CONFIG] var(s) missing from the deployed .env: ${missingAlways.join(', ')} ` +
        '(prod CONNECT_BASE_URL is https://regroup-app.com/connect). Without it no house ' +
        'can connect a bank account to collect rent.',
    );
  }
  const missingBilling = BILLING_REQUIRED.filter(missing);
  if (missingBilling.length) {
    const message =
      `${missingBilling.length} tier billing [CONFIG] var(s) missing from the deployed .env:\n    - ` +
      missingBilling.join('\n    - ') +
      '\n  Reference values are in regroup/scripts/stripe-prices.env. Do NOT use ' +
      'functions/.env.local (emulator-only, not deployed). Do NOT put Stripe SECRET/webhook ' +
      'keys here — those go in Secret Manager.';
    (billingEnabled || strict ? errors : warnings).push(message);
  }
  return { errors, warnings };
}

function main() {
  const strict = process.argv.includes('--strict');
  const projectId = resolveProjectId();
  const { env, files } = loadDeployConfig(projectId);

  console.log(
    `[preflight-billing] project: ${projectId || '(unresolved)'} | ` +
      `config source: ${files.length ? `functions/{${files.join(', ')}}` : 'NONE — no functions/.env or functions/.env.' + (projectId || '<project>') + ' found; all CONFIG vars will be UNSET in the deploy'}`,
  );

  // A deploy with no config file creates new functions with no env vars at all
  // (no price IDs, no CONNECT_BASE_URL), and a clean worktree never has one: the
  // files are gitignored. Refuse rather than warn.
  if (!files.length) {
    console.error(
      `[preflight-billing] ✗ no deploy config for ${projectId || 'this project'}. Deploy blocked. ` +
        `Production: run \`npm --prefix functions run env:write -- --project phoenix-cleanhouse\` ` +
        '(it writes functions/.env.phoenix-cleanhouse from scripts/stripe-prices.env). Other projects: ' +
        "write functions/.env.<project> from that project's own values.",
    );
    process.exit(1);
  }

  // Production's config is committed (scripts/stripe-prices.env): a deployed
  // file that differs is stale, and a stale one without TIER_BILLING_ENABLED
  // would otherwise turn the checks below into warnings. Before the secret
  // lookup, so a stale file never reaches the CLI.
  refuseStaleDeployConfig({ projectId, regroupDir: REGROUP_DIR, deployedEnv: env, parseEnvFile });

  const { errors, warnings } = configFindings(env, {
    strict,
    expectedApiVersion: EXPECTED_API_VERSION,
    pinProblem: API_VERSION_PIN_PROBLEM,
  });

  // --- [SECRET] best-effort check (warn-only unless --strict) ---------------
  const secretIssues = [];
  for (const name of SECRET_NAMES) {
    const status = checkSecret(name, projectId);
    if (status === 'missing') {
      // Non-zero exit ≠ definitely absent: could be missing, or a login/IAM
      // access issue. Don't over-assert.
      secretIssues.push(
        `${name} not found or not accessible (verify it's set + you have access: firebase login / secretmanager IAM)`,
      );
    } else if (status === 'unavailable') {
      secretIssues.push(`${name} could not be confirmed (firebase CLI not available/authed here)`);
    }
  }
  if (secretIssues.length) {
    warnings.push(
      'Secret Manager not confirmed for:\n      - ' +
        secretIssues.join('\n      - ') +
        '\n    Set each with: firebase functions:secrets:set <NAME>  (NEVER put these in any .env file).',
    );
  }

  for (const w of warnings) console.warn(`[preflight-billing] ⚠ ${w}`);

  if (errors.length) {
    for (const e of errors) console.error(`[preflight-billing] ✗ ${e}`);
    console.error(
      `[preflight-billing] ✗ ${errors.length} blocking issue(s) above — deploy blocked.`,
    );
    process.exit(1);
  }

  if (strict && warnings.length) {
    console.error('[preflight-billing] ✗ --strict: warnings above are fatal. Deploy blocked.');
    process.exit(1);
  }

  console.log(
    '[preflight-billing] ✓ deploy config checked' +
      (warnings.length
        ? ` (${warnings.length} warning(s) above — not fatal without --strict)`
        : ''),
  );
}

module.exports = { configFindings, CONFIG_REQUIRED, ALWAYS_REQUIRED, BILLING_REQUIRED };

if (require.main === module) main();
