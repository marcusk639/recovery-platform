/**
 * Gen-1 functions don't get setGlobalOptions' secrets. Each one that reaches
 * a secret binds it itself; otherwise it runs on whatever plaintext env an old
 * deploy left behind (which put them in Stripe test mode in production).
 */

// Reading a v1 trigger's endpoint needs a project id.
process.env.GCLOUD_PROJECT = 'demo-homegroups-test';

// Some modules touch Firestore at load; any chain of calls on these stubs works.
jest.mock('../utils/firebase', () => {
  const chain: unknown = new Proxy(() => chain, {
    get: () => chain,
    apply: () => chain,
  });
  return { db: chain, admin: chain };
});

type Endpoint = { secretEnvironmentVariables?: { key: string }[] };
const boundSecrets = (fn: unknown) =>
  ((fn as { __endpoint?: Endpoint }).__endpoint?.secretEnvironmentVariables ?? [])
    .map((s) => s.key)
    .sort();

const STRIPE = [
  'RATS_API_KEY',
  'STRIPE_CONNECT_WEBHOOK_SECRET',
  'STRIPE_PRODUCT_ID_GROUP',
  'STRIPE_PRODUCT_ID_INTERGROUP_A',
  'STRIPE_PRODUCT_ID_INTERGROUP_B',
  'STRIPE_PUBLISHABLE_KEY',
  'STRIPE_SECRET_KEY',
  'STRIPE_WEBHOOK_SECRET',
];

it('binds the live Stripe secrets to the subscription reconciler', () => {
  const { scheduledSubscriptionReconciler } = jest.requireActual(
    '../triggers/pubsub/scheduledSubscriptionReconciler',
  );
  expect(boundSecrets(scheduledSubscriptionReconciler)).toEqual(STRIPE);
});

it.each([
  ['../triggers/firestore/onGroupCreate', 'onGroupCreateSetGeolocation'],
  ['../triggers/firestore/onMeetingCreate', 'onMeetingCreate'],
  ['../triggers/firestore/onMeetingUpdate', 'updateFutureMeetingInstances'],
  ['../triggers/pubsub/scheduledInstanceGenerator', 'generateDailyMeetingInstances'],
])('binds the Maps key to %s %s', (path, name) => {
  expect(boundSecrets(jest.requireActual(path)[name])).toEqual(['GOOGLE_MAPS_API_KEY']);
});
