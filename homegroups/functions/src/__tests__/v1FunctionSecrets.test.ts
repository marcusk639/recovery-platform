/**
 * Gen-1 functions don't get setGlobalOptions' secrets. They bind the same list
 * through functionsV1WithSecrets (utils/v1Functions.ts); otherwise one runs on
 * whatever plaintext env an old deploy left behind (which put them in Stripe
 * test mode in production).
 */
import { RUNTIME_SECRET_NAMES } from '../utils/runtimeSecrets';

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

const ALL = [...RUNTIME_SECRET_NAMES].sort();

it('binds every runtime secret, live Stripe included, to the subscription reconciler', () => {
  const { scheduledSubscriptionReconciler } = jest.requireActual(
    '../triggers/pubsub/scheduledSubscriptionReconciler',
  );
  expect(boundSecrets(scheduledSubscriptionReconciler)).toEqual(ALL);
});

it.each([
  ['../triggers/firestore/onGroupCreate', 'onGroupCreateSetGeolocation'],
  ['../triggers/firestore/onMeetingCreate', 'onMeetingCreate'],
  ['../triggers/firestore/onMeetingUpdate', 'updateFutureMeetingInstances'],
  ['../triggers/pubsub/scheduledInstanceGenerator', 'generateDailyMeetingInstances'],
])('binds every runtime secret, the Maps key included, to %s %s', (path, name) => {
  const bound = boundSecrets(jest.requireActual(path)[name]);
  expect(bound).toContain('GOOGLE_MAPS_API_KEY');
  expect(bound).toEqual(ALL);
});
