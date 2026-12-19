import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import Stripe from 'stripe';
import { pinnedStripeApiVersion } from '../../launchConfig';
import { assertLocalSandbox } from '../../stripeSandbox';

/**
 * The payment suite's own emulator project. Separate from the manual-testing emulators'
 * demo-regroup-e2e, so the suite's env file (.env.demo-regroup-payments) never touches the
 * one Maestro and e2e:preflight use.
 */
export const PAYMENTS_PROJECT = 'demo-regroup-payments';
/** The manual-testing emulators (scripts/test-prep.sh). Only the new-house journey runs there. */
export const MANUAL_PROJECT = 'demo-regroup-e2e';
const DEMO_PROJECTS = [PAYMENTS_PROJECT, MANUAL_PROJECT];

/** The emulator project this run talks to: the payment suite's unless GCLOUD_PROJECT names the other. */
export function currentProject(env: NodeJS.ProcessEnv = process.env): string {
  return env.GCLOUD_PROJECT === MANUAL_PROJECT ? MANUAL_PROJECT : PAYMENTS_PROJECT;
}
export const PROJECT = currentProject();

export const PAYMENTS_FUNCTIONS_BASE = `http://127.0.0.1:5101/${PAYMENTS_PROJECT}/us-central1`;
/** Each project's own functions emulator: firebase.payments.json, and firebase.e2e.json (test-prep.sh). */
const DEFAULT_FUNCTIONS_BASE: Record<string, string> = {
  [PAYMENTS_PROJECT]: PAYMENTS_FUNCTIONS_BASE,
  [MANUAL_PROJECT]: `http://127.0.0.1:5001/${MANUAL_PROJECT}/us-central1`,
};

/** The payment suite's emulator, or another local one (E2E_FUNCTIONS_BASE). Never a deployed project. */
export function functionsBase(env: NodeJS.ProcessEnv = process.env): string {
  const project = currentProject(env);
  const base = env.E2E_FUNCTIONS_BASE ?? DEFAULT_FUNCTIONS_BASE[project];
  if (!new RegExp(`^http://127\\.0\\.0\\.1:\\d+/${project}/us-central1$`).test(base)) {
    throw new Error(`Refusing to run: ${base} is not a local ${project} emulator.`);
  }
  return base;
}
export const FUNCTIONS_BASE = functionsBase();
export const CONFIG_DIR = path.join(os.homedir(), '.config', 'regroup-e2e');
export const LOCAL_KEY_FILE = 'stripe-local-secret-key.txt';
export const LOCAL_WEBHOOK_SECRET_FILE = 'stripe-local-webhook-secret.txt';
/**
 * The Connect endpoint's own secret. It must differ from the platform one: with one value for
 * both, a Connect handler that verified with the platform secret would still pass the suite.
 */
export const LOCAL_CONNECT_WEBHOOK_SECRET_FILE = 'stripe-local-connect-webhook-secret.txt';
export const LOCAL_CONNECT_ACCOUNT_FILE = 'stripe-local-connect-account.txt';
export const LOCAL_PRICES_FILE = 'stripe-local-prices.json';
/** The functions emulator reads its Stripe secrets from here, not from CONFIG_DIR. */
export const EMULATOR_SECRET_FILE = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'functions',
  '.secret.local',
);

/** Reads a local config file. Its value is never logged; errors name only the file. */
export function readConfigFile(name: string, configDir: string = CONFIG_DIR): string {
  const file = path.join(configDir, name);
  if (!fs.existsSync(file))
    throw new Error(`missing ${file}: see the payment suite section of maestro/README.md`);
  const value = fs.readFileSync(file, 'utf8').trim();
  if (!value)
    throw new Error(`${file} is empty: see the payment suite section of maestro/README.md`);
  return value;
}

/**
 * Refuses unless the emulator is a demo project on emulators. The Stripe suites allow only
 * the payment suite's project; the new-house journey may also run on the manual emulators.
 */
export function assertEmulatorEnv(
  env: NodeJS.ProcessEnv = process.env,
  allowed: readonly string[] = [PAYMENTS_PROJECT],
): void {
  if (
    !allowed.includes(env.GCLOUD_PROJECT ?? '') ||
    !DEMO_PROJECTS.includes(env.GCLOUD_PROJECT ?? '')
  ) {
    throw new Error(
      `Refusing to run: the project must be ${allowed.join(' or ')}, not ${env.GCLOUD_PROJECT}.`,
    );
  }
  for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
    if (!env[name])
      throw new Error(`Refusing to run: ${name} is not set, so this isn't an emulator run.`);
  }
}

// firebase-tools' parseStrict (lib/functions/env.js, checked against 15.29.0) refuses these.
// When it refuses .secret.local, the functions emulator carries on with no file values at all,
// so every secret comes from the shell's environment, unchecked.
const RESERVED_KEYS = [
  'FIREBASE_CONFIG',
  'CLOUD_RUNTIME_CONFIG',
  'EVENTARC_CLOUD_EVENT_SOURCE',
  'ENTRY_POINT',
  'GCP_PROJECT',
  'GCLOUD_PROJECT',
  'GOOGLE_CLOUD_PROJECT',
  'FUNCTION_TRIGGER_TYPE',
  'FUNCTION_NAME',
  'FUNCTION_MEMORY_MB',
  'FUNCTION_TIMEOUT_SEC',
  'FUNCTION_IDENTITY',
  'FUNCTION_REGION',
  'FUNCTION_TARGET',
  'FUNCTION_SIGNATURE_TYPE',
  'K_SERVICE',
  'K_REVISION',
  'PORT',
  'K_CONFIGURATION',
];
const RESERVED_PREFIXES = ['X_GOOGLE_', 'FIREBASE_', 'EXT_', 'KIT_'];
const RESERVED_PREFIX_ALLOWLIST = [
  'FIREBASE_SECRET_REF_',
  'EXT_MIGRATED_SYSTEM_',
  'EXT_SELECTED_EVENTS',
];

function reservedKey(name: string): boolean {
  if (RESERVED_KEYS.includes(name) || RESERVED_PREFIX_ALLOWLIST.includes(name)) return true;
  return RESERVED_PREFIXES.some(
    (prefix) =>
      name.startsWith(prefix) && !RESERVED_PREFIX_ALLOWLIST.some((known) => name.startsWith(known)),
  );
}

/** A quoted value keeps what is inside the quotes; an unquoted one ends at a # comment. */
function secretValue(raw: string, where: string): string {
  const value = raw.trim();
  if (!/^['"]/.test(value)) return value.replace(/#.*$/, '').trim();
  // firebase-tools reads \" as an escape, so a quote it closes may not be the one seen here.
  if (value.includes('\\')) throw new Error(`${where} has a backslash in a quoted value`);
  const quoted =
    /^"((?:\\"|[^"])*)"\s*(?:#.*)?$/.exec(value) ?? /^'((?:\\'|[^'])*)'\s*(?:#.*)?$/.exec(value);
  // An unclosed quote runs on to the next one in firebase-tools, swallowing the lines between.
  if (!quoted) throw new Error(`${where} opens a quote it doesn't close on the same line`);
  return quoted[1];
}

/**
 * One value per name. Refuses every line firebase-tools would refuse (it then drops the whole
 * file), and a repeated name: which one the emulator uses isn't defined here. Errors name the
 * line number, never its text, which may hold a secret.
 */
function parseSecretFile(file: string): Map<string, string> {
  const values = new Map<string, string>();
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const where = `${file} line ${index + 1}`;
    const match = /^\s*(?:export\s+)?([\w./]+)\s*=(.*)$/.exec(line);
    if (!match)
      throw new Error(`${where} is not NAME=value; firebase-tools would ignore the whole file`);
    const [, name, raw] = match;
    if (!/^[A-Z_][A-Z0-9_]*$/.test(name))
      throw new Error(
        `${where} is not an uppercase name; firebase-tools would ignore the whole file`,
      );
    if (reservedKey(name))
      throw new Error(
        `${where} sets a name firebase-tools reserved; it would ignore the whole file`,
      );
    if (values.has(name)) throw new Error(`${file} sets ${name} more than once; keep one line`);
    values.set(name, secretValue(raw, where));
  });
  return values;
}

/** Where the functions declare their secrets (defineSecret). A test keeps them all in this file. */
export const FUNCTIONS_CONFIG_FILE = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'functions',
  'src',
  'config.ts',
);

/** The name of every secret the functions declare. */
export function functionSecretNames(configFile: string = FUNCTIONS_CONFIG_FILE): string[] {
  const source = fs.readFileSync(configFile, 'utf8');
  const names = [...source.matchAll(/defineSecret\(\s*["']([A-Z0-9_]+)["']/g)].map((m) => m[1]);
  if (names.length === 0) throw new Error(`found no defineSecret in ${configFile}`);
  return names;
}

/**
 * The functions emulator spawns its workers with the shell's environment underneath
 * .secret.local, so a function secret set in the shell reaches the functions unchecked:
 * for every name the file doesn't set, and for all of them when firebase-tools drops the file.
 * run-payment-suite.sh unsets them; this refuses a run that kept any. Names only, never values.
 */
export function assertNoInheritedSecrets(
  env: NodeJS.ProcessEnv = process.env,
  names: readonly string[] = functionSecretNames(),
): void {
  const inherited = names.filter((name) => env[name] !== undefined);
  if (inherited.length > 0) {
    throw new Error(
      `Refusing to run: ${inherited.join(', ')} is set in the environment, and the functions ` +
        'emulator would use it; unset it (run-payment-suite.sh does).',
    );
  }
}

/**
 * The functions emulator charges with .secret.local, not with the harness's key files.
 * Maestro testing puts the e2e sandbox's values there, and that sandbox's webhooks write
 * to staging, so every Stripe suite checks the file holds the regroup-local values.
 * Compares without printing any value.
 */
export function assertEmulatorSecrets(
  secretFile: string = EMULATOR_SECRET_FILE,
  configDir: string = CONFIG_DIR,
): void {
  if (!fs.existsSync(secretFile))
    throw new Error(`missing ${secretFile}: set it as in maestro/README.md`);
  const values = parseSecretFile(secretFile);
  const expected: Record<string, string> = {
    STRIPE_SECRET_KEY: readConfigFile(LOCAL_KEY_FILE, configDir),
    STRIPE_TEST_WEBHOOK_SECRET: readConfigFile(LOCAL_WEBHOOK_SECRET_FILE, configDir),
    STRIPE_CONNECT_TEST_WEBHOOK_SECRET: readConfigFile(LOCAL_CONNECT_WEBHOOK_SECRET_FILE, configDir),
  };
  if (expected.STRIPE_CONNECT_TEST_WEBHOOK_SECRET === expected.STRIPE_TEST_WEBHOOK_SECRET) {
    throw new Error(
      `${LOCAL_CONNECT_WEBHOOK_SECRET_FILE} holds the platform webhook secret; give the Connect ` +
        'endpoint its own value (maestro/README.md), or the suite cannot tell the endpoints apart',
    );
  }
  for (const [name, want] of Object.entries(expected)) {
    const have = values.get(name);
    if (!have) throw new Error(`${secretFile} has no ${name}; set it as in maestro/README.md`);
    if (have !== want) {
      throw new Error(
        `${secretFile} ${name} is not the regroup-local value; set it as in maestro/README.md`,
      );
    }
  }
  for (const [name, value] of values) {
    if (/^SG\./.test(value))
      throw new Error(
        `${secretFile} ${name} holds a real SendGrid key; remove it so tests can't send email`,
      );
  }
}

export function localStripe(): { stripe: Stripe; key: string } {
  const key = readConfigFile(LOCAL_KEY_FILE);
  return {
    key,
    stripe: new Stripe(key, { apiVersion: pinnedStripeApiVersion() as never }),
  };
}

/**
 * Every Stripe suite starts here: the payment suite's own emulator, whose secrets are the
 * regroup-local ones, and the local sandbox only.
 */
export async function assertSafeTarget(env: NodeJS.ProcessEnv = process.env): Promise<Stripe> {
  assertEmulatorEnv(env);
  if (functionsBase(env) !== PAYMENTS_FUNCTIONS_BASE) {
    throw new Error(
      `Refusing to run: Stripe suites use only the payment suite emulator (${PAYMENTS_FUNCTIONS_BASE}).`,
    );
  }
  assertNoInheritedSecrets(env);
  assertEmulatorSecrets();
  const { stripe, key } = localStripe();
  await assertLocalSandbox(stripe, key);
  return stripe;
}
