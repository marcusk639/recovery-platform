/**
 * The secrets index.ts binds to every function. In production the Stripe
 * config in utils/stripe.ts reads these names from process.env, so a name
 * missing here is undefined at runtime: without STRIPE_PRODUCT_ID_GROUP the
 * group price, subscribe and claim callables throw "Stripe product ID for
 * groups is not configured" (seen on 54 services in Dec 2026).
 */
import { RUNTIME_SECRET_NAMES } from '../utils/runtimeSecrets';
import { functionsV1WithSecrets } from '../utils/v1Functions';

describe('secrets bound to every function', () => {
  it.each([
    'STRIPE_SECRET_KEY',
    'STRIPE_WEBHOOK_SECRET',
    'STRIPE_CONNECT_WEBHOOK_SECRET',
    'STRIPE_PRODUCT_ID_GROUP',
    // getStripePublishableKey hands this to web and mobile; unbound, every
    // client checkout fails to load Stripe.
    'STRIPE_PUBLISHABLE_KEY',
    // createIntergroup / upgradeIntergroupTier read these.
    'STRIPE_PRODUCT_ID_INTERGROUP_A',
    'STRIPE_PRODUCT_ID_INTERGROUP_B',
    'SENDGRID_API_KEY',
    'RATS_API_KEY',
    'GOOGLE_MAPS_API_KEY',
  ])('include %s', (name) => {
    expect(RUNTIME_SECRET_NAMES).toContain(name);
  });

  // Binding a STRIPE_TEST_* secret would switch production to test mode
  // (utils/stripe.ts keys isTestMode on STRIPE_TEST_SECRET_KEY).
  it('include no test-mode Stripe secret', () => {
    expect(RUNTIME_SECRET_NAMES.filter((n) => n.includes('_TEST_'))).toEqual([]);
  });

  // setGlobalOptions reaches 2nd-gen functions only; 1st-gen triggers bind
  // the same list through functionsV1WithSecrets.
  it('are bound to a 1st-gen function too', () => {
    process.env.GCLOUD_PROJECT ??= 'demo-test';
    const fn: any = functionsV1WithSecrets.pubsub
      .schedule('every 24 hours')
      .onRun(async () => null);
    const bound = (fn.__endpoint.secretEnvironmentVariables ?? []).map(
      (s: { key: string }) => s.key,
    );
    expect([...bound].sort()).toEqual([...RUNTIME_SECRET_NAMES].sort());
  });
});
