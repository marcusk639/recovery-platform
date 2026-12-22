/**
 * utils/stripe wiring: the emulator never builds a client with a live key,
 * and clients get a publishable key only when it matches the secret key.
 */

jest.mock('stripe', () => jest.fn().mockImplementation(() => ({ customers: { list: jest.fn() } })));
jest.mock('firebase-functions/logger', () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}));

const ENV_KEYS = [
  'FUNCTIONS_EMULATOR',
  'STRIPE_SECRET_KEY',
  'STRIPE_TEST_SECRET_KEY',
  'STRIPE_PUBLISHABLE_KEY',
  'STRIPE_TEST_PUBLISHABLE_KEY',
  'RATS_API_KEY',
];
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function loadStripeModule(env: Record<string, string>) {
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, { RATS_API_KEY: 'rats' }, env);
  let mod: typeof import('../utils/stripe') | undefined;
  jest.isolateModules(() => {
    mod = jest.requireActual('../utils/stripe');
  });
  return mod!;
}

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe('the Stripe client in the functions emulator', () => {
  it('refuses a live secret key', () => {
    const { stripe } = loadStripeModule({
      FUNCTIONS_EMULATOR: 'true',
      STRIPE_SECRET_KEY: 'sk_live_x',
    });
    expect(() => stripe.customers).toThrow(/live Stripe key/);
  });

  it('builds with a test key', () => {
    const { stripe } = loadStripeModule({
      FUNCTIONS_EMULATOR: 'true',
      STRIPE_SECRET_KEY: 'sk_test_x',
    });
    expect(stripe.customers).toBeDefined();
  });
});

describe('getPublishableKey', () => {
  it('returns STRIPE_PUBLISHABLE_KEY when it matches a live secret key', () => {
    const { getPublishableKey } = loadStripeModule({
      STRIPE_SECRET_KEY: 'sk_live_x',
      STRIPE_PUBLISHABLE_KEY: 'pk_live_y',
    });
    expect(getPublishableKey()).toBe('pk_live_y');
  });

  it('refuses a test publishable key next to a live secret key', () => {
    const { getPublishableKey } = loadStripeModule({
      STRIPE_SECRET_KEY: 'sk_live_x',
      STRIPE_PUBLISHABLE_KEY: 'pk_test_y',
    });
    expect(() => getPublishableKey()).toThrow(/test mode.*live mode/);
  });

  it('uses the test pair in test mode', () => {
    const { getPublishableKey } = loadStripeModule({
      STRIPE_TEST_SECRET_KEY: 'sk_test_x',
      STRIPE_TEST_PUBLISHABLE_KEY: 'pk_test_y',
      STRIPE_PUBLISHABLE_KEY: 'pk_live_z',
    });
    expect(getPublishableKey()).toBe('pk_test_y');
  });
});
