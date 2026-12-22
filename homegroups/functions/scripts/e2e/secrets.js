/**
 * The pure half of write-emulator-secrets.js: choosing values and merging them
 * into functions/.secret.local. Every Stripe value is checked to be test-mode;
 * a live value is refused, never written or kept. Error messages name the
 * variable, never the value.
 */
'use strict';

const KINDS = {
  // Anchored end to end, so a value can never carry a second line into
  // .secret.local.
  secret: { pattern: /^(sk|rk)_test_[A-Za-z0-9_]+$/, label: 'test-mode secret key (sk_test_/rk_test_)' },
  publishable: { pattern: /^pk_test_[A-Za-z0-9_]+$/, label: 'test-mode publishable key (pk_test_)' },
};
const PRODUCT_ID = /^prod_[A-Za-z0-9]+$/;
const WEBHOOK_SECRET = /^whsec_[A-Za-z0-9]+$/;
const trimmed = (value) => (typeof value === 'string' ? value.trim() : value);
const PLACEHOLDERS = {
  secret: 'sk_test_placeholder_set_HOMEGROUPS_E2E_STRIPE_SECRET_KEY',
  publishable: 'pk_test_placeholder_set_HOMEGROUPS_E2E_STRIPE_PUBLISHABLE_KEY',
};
const LIVE = /(^|_)live_/;

/** Sandbox lookup keys -> the env names the functions read the product ids from. */
const LOOKUP_KEYS = {
  homegroups_group_yearly: 'STRIPE_PRODUCT_ID_GROUP',
  homegroups_intergroup_a_yearly: 'STRIPE_PRODUCT_ID_INTERGROUP_A',
  homegroups_intergroup_b_yearly: 'STRIPE_PRODUCT_ID_INTERGROUP_B',
};

function checkKey(kind, value, where) {
  if (LIVE.test(value)) {
    throw new Error(`Refusing a live Stripe key (${where}): the emulator runs in test mode only.`);
  }
  if (!KINDS[kind].pattern.test(value)) {
    throw new Error(`The value ${where} is not a ${KINDS[kind].label}.`);
  }
}

/**
 * The Stripe key to write: the env value, else a test key already in
 * .secret.local, else the staging project's (fetchStaging, asked only then),
 * else a placeholder (Stripe calls then fail, the rest works). A live or
 * malformed env or file value is an error; a staging value that is not a test
 * key of the right kind just falls through to the placeholder, with a note.
 */
function pickStripeKey({ kind, envValue, existingValue, fetchStaging }) {
  if (!KINDS[kind]) throw new Error(`Unknown Stripe key kind "${kind}".`);
  envValue = trimmed(envValue);
  existingValue = trimmed(existingValue);
  if (envValue) {
    checkKey(kind, envValue, 'from the environment');
    return { value: envValue, source: 'env' };
  }
  if (existingValue && existingValue !== PLACEHOLDERS[kind]) {
    checkKey(kind, existingValue, 'already in .secret.local');
    return { value: existingValue, source: 'existing' };
  }
  const placeholder = { value: PLACEHOLDERS[kind], source: 'placeholder' };
  const staged = trimmed(fetchStaging ? fetchStaging() : undefined);
  if (!staged) return placeholder;
  try {
    checkKey(kind, staged, 'in homegroups-e2e Secret Manager');
    return { value: staged, source: 'staging' };
  } catch (error) {
    return { ...placeholder, note: error.message };
  }
}

/** Product ids for the three Homegroups prices, from a Stripe price list. */
function productIdsFromPrices(prices) {
  if (prices.some((p) => p.livemode)) {
    throw new Error('Stripe returned live mode prices: the Stripe CLI profile is not the sandbox.');
  }
  const ids = {};
  for (const [lookupKey, envName] of Object.entries(LOOKUP_KEYS)) {
    const price = prices.find((p) => p.lookup_key === lookupKey);
    if (!price) throw new Error(`No sandbox price has lookup_key ${lookupKey}.`);
    const id = typeof price.product === 'string' ? price.product : price.product.id;
    if (!PRODUCT_ID.test(id)) throw new Error(`The ${lookupKey} price has a malformed product id.`);
    ids[envName] = id;
  }
  return ids;
}

function assertWebhookSecret(value) {
  if (typeof value !== 'string' || !WEBHOOK_SECRET.test(value)) {
    throw new Error('`stripe listen --print-secret` did not return a whsec_ secret.');
  }
}

/** KEY=VALUE lines of a .secret.local file (quotes stripped, comments skipped). */
function parseSecretFile(text) {
  const values = {};
  for (const line of text.split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (match) values[match[1]] = match[2].trim().replace(/^"(.*)"$/, '$1');
  }
  return values;
}

/** The file with each update replacing its key's line, or appended. */
function mergeSecretFile(text, updates) {
  for (const [name, value] of Object.entries(updates)) {
    if (/[\r\n]/.test(String(value))) {
      throw new Error(`Refusing to write ${name}: its value contains a line break.`);
    }
  }
  const lines = text === '' ? [] : text.replace(/\n$/, '').split('\n');
  const pending = { ...updates };
  const merged = lines.map((line) => {
    const name = (line.match(/^([A-Z0-9_]+)=/) || [])[1];
    if (!name || !(name in pending)) return line;
    const value = pending[name];
    delete pending[name];
    return `${name}=${value}`;
  });
  const added = Object.entries(pending).map(([name, value]) => `${name}=${value}`);
  return [...merged, ...added].join('\n') + '\n';
}

module.exports = {
  LOOKUP_KEYS,
  PLACEHOLDERS,
  pickStripeKey,
  productIdsFromPrices,
  assertWebhookSecret,
  parseSecretFile,
  mergeSecretFile,
};
