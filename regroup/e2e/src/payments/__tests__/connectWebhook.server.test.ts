/**
 * The Connect endpoint (handleStripeConnectWebhook) verifies with its own secrets, not
 * the platform's. The suite gives the two endpoints different secrets (assertEmulatorSecrets),
 * so a Connect handler that fell back to the platform secret fails here.
 *
 * account.updated re-reads the account from Stripe and writes its status to the house
 * whose stripeAccountId it is. Every connected house in the suite shares the one test
 * account, and the handler takes the first house its query returns, so these tests
 * find that house with the same query, mark it stale, and put it back afterwards.
 */
import type Stripe from 'stripe';
import { pinnedStripeApiVersion } from '../../launchConfig';
import { deliver, endpointSecret } from '../harness/eventPump';
import { adminDb, seedConnectedHouse, seedOperator, uniqueId } from '../harness/fixtures';
import { assertSafeTarget, LOCAL_CONNECT_ACCOUNT_FILE, readConfigFile } from '../harness/guards';
import { waitFor } from '../harness/waitFor';

let stripe: Stripe;
let accountId: string;
let houseId: string;
let original: Record<string, unknown>;

const STRIPE_FIELDS = ['stripeStatus', 'stripeChargesEnabled', 'stripePayoutsEnabled', 'stripeRequirements'];
const STALE = { stripeStatus: 'pending', stripeChargesEnabled: false, stripePayoutsEnabled: false };
const nowS = () => Math.floor(Date.now() / 1000);
const marker = async (id: string) => (await adminDb().doc(`webhookEvents/${id}`).get()).data()?.status;
const house = async () => (await adminDb().doc(`houses/${houseId}`).get()).data() ?? {};

/** The house the handler acts on: the same query as lookupHouseByStripeAccountId. */
async function handlerHouseId(): Promise<string> {
  const snap = await adminDb().collection('houses').where('stripeAccountId', '==', accountId).limit(1).get();
  if (snap.empty) throw new Error(`no house has ${accountId}`);
  return snap.docs[0].id;
}

/** An account.updated event as a Connect endpoint receives it: `account` names the connected account. */
async function accountUpdated(): Promise<object> {
  return {
    id: `evt_${uniqueId('connect')}`,
    object: 'event',
    type: 'account.updated',
    account: accountId,
    livemode: false,
    created: nowS(),
    api_version: pinnedStripeApiVersion(),
    data: { object: await stripe.accounts.retrieve(accountId) },
  };
}

beforeAll(async () => {
  stripe = await assertSafeTarget();
  accountId = readConfigFile(LOCAL_CONNECT_ACCOUNT_FILE);
  await seedConnectedHouse(await seedOperator());
  houseId = await handlerHouseId();
  const data = await house();
  original = Object.fromEntries(STRIPE_FIELDS.filter((f) => f in data).map((f) => [f, data[f]]));
});

beforeEach(() => adminDb().doc(`houses/${houseId}`).update(STALE));

afterAll(async () => {
  if (houseId) await adminDb().doc(`houses/${houseId}`).update(original);
});

test('a Connect event signed with the platform secret is refused at the Connect endpoint', async () => {
  const event = (await accountUpdated()) as { id: string };
  const res = await deliver(event, { endpoint: 'connect', secret: endpointSecret('platform') });
  expect(res.status).toBe(400);
  expect(await marker(event.id)).toBeUndefined();
  expect(await house()).toMatchObject(STALE);
});

test('a Connect event signed with the Connect secret is refused at the platform endpoint', async () => {
  const event = (await accountUpdated()) as { id: string };
  const res = await deliver(event, { endpoint: 'platform', secret: endpointSecret('connect') });
  expect(res.status).toBe(400);
  expect(await marker(event.id)).toBeUndefined();
  expect(await house()).toMatchObject(STALE);
});

test('account.updated at the Connect endpoint re-reads the account and writes its status to the house', async () => {
  const event = (await accountUpdated()) as { id: string };
  const res = await deliver(event, { endpoint: 'connect' });
  expect(res.status).toBe(200);
  expect(await waitFor(() => marker(event.id), (status) => status === 'done')).toBe('done');
  // stripe-local-setup.ts refuses to run unless the account can take charges and payouts.
  expect(await house()).toMatchObject({ stripeStatus: 'active', stripeChargesEnabled: true, stripePayoutsEnabled: true });
});
