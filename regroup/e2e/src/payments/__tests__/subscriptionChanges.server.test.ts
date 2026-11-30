import type Stripe from 'stripe';
import * as fs from 'fs';
import * as path from 'path';
import { getAuth } from 'firebase-admin/auth';
import { callAs, signIn } from '../harness/callables';
import { advance, clockedOperator, deleteOpenClocks } from '../harness/clock';
import { deliverType, docData, houseStatus, inviteInput, lifecycle, newHouseInput, nowS, operatorMeta } from '../harness/flows';
import { adminApp, adminDb, seedConnectedHouse, seedHouse, seedResident, uniqueId } from '../harness/fixtures';
import { assertSafeTarget, CONFIG_DIR, LOCAL_PRICES_FILE } from '../harness/guards';

let stripe: Stripe;
let prices: Record<string, string>;
beforeAll(async () => {
  stripe = await assertSafeTarget();
  prices = JSON.parse(fs.readFileSync(path.join(CONFIG_DIR, LOCAL_PRICES_FILE), 'utf8'));
});
afterAll(() => deleteOpenClocks(stripe));

const DELETED = 'customer.subscription.deleted';
const UPDATED = 'customer.subscription.updated';

test('SUB-030: cancel at period end keeps access until then, then blocks', async () => {
  const { op, house } = await lifecycle(stripe);
  const since = nowS() - 5;
  const subscription = await stripe.subscriptions.update(op.subscriptionId, { cancel_at_period_end: true });
  await deliverType(stripe, { since, objectId: op.customerId, type: UPDATED });
  expect(await houseStatus(house.id)).toBe('trialing');

  await advance(stripe, op.clockId, (subscription.trial_end as number) + 3600);
  await deliverType(stripe, { since, objectId: op.customerId, type: DELETED });
  expect(await houseStatus(house.id)).toBe('canceled');
  expect((await callAs(op.uid, 'createHouses', newHouseInput())).errorCode).toBe('failed-precondition');
});

test('SUB-031: cancel immediately blocks at once, and the operator record says so', async () => {
  const { op, house } = await lifecycle(stripe);
  const since = nowS() - 5;
  await stripe.subscriptions.cancel(op.subscriptionId);
  await deliverType(stripe, { since, objectId: op.customerId, type: DELETED });
  expect(await houseStatus(house.id)).toBe('canceled');
  expect((await operatorMeta(op.uid)).status).toBe('canceled');
  expect((await callAs(op.uid, 'createHouses', newHouseInput())).errorCode).toBe('failed-precondition');
});

test('SUB-032: reactivating after a cancel is entitled, on the same customer, with no second trial', async () => {
  const { op, house } = await lifecycle(stripe);
  const since = nowS() - 5;
  await stripe.subscriptions.cancel(op.subscriptionId);
  await deliverType(stripe, { since, objectId: op.customerId, type: DELETED });
  await adminDb().doc(`users/${op.uid}`).update({ 'subscriptionMetadata.status': 'canceled' });

  const res = await callAs(op.uid, 'reactivateOperatorSubscription', {
    user: { id: op.uid, subscriptionMetadata: { status: 'canceled', subscriptionId: op.subscriptionId, customerId: op.customerId } },
  });
  expect(res.errorMessage).toBeUndefined();
  const meta = await operatorMeta(op.uid);
  expect(meta.status).toBe('active');
  expect(meta.customerId).toBe(op.customerId);
  const fresh = await stripe.subscriptions.retrieve(meta.subscriptionId);
  expect(fresh.trial_end).toBeNull();
  expect((await docData(`houses/${house.id}`)).ownerId).toBe(op.uid);
  expect(await houseStatus(house.id)).toBe('active');
  expect((await docData(`subscriptions/${meta.subscriptionId}`)).status).toBe('active');
});

test('SUB-033: upgrade and downgrade change the price, and the tier follows', async () => {
  const { op } = await lifecycle(stripe);
  const since = nowS() - 5;
  const subscription = await stripe.subscriptions.retrieve(op.subscriptionId);
  await stripe.subscriptions.update(op.subscriptionId, {
    items: [{ id: subscription.items.data[0].id, price: prices.STRIPE_PRICE_TRAD_PROFESSIONAL }],
    metadata: { tier: 'professional' },
  });
  await deliverType(stripe, { since, objectId: op.customerId, type: UPDATED });
  expect((await docData(`subscriptions/${op.subscriptionId}`)).planId).toBe(prices.STRIPE_PRICE_TRAD_PROFESSIONAL);
  expect((await operatorMeta(op.uid)).tier).toBe('professional');
  expect((await operatorMeta(op.uid)).maxResidents).toBe(20);
});

const atResidentLimit = async () => {
  const { op, house } = await lifecycle(stripe);
  await adminDb().doc(`users/${op.uid}`).update({
    'subscriptionMetadata.maxResidents': 1,
    'subscriptionMetadata.status': 'active',
    'subscriptionMetadata.houses': { [house.id]: { numberOfGuests: 1 } },
  });
  await adminDb().doc(`houses/${house.id}`).update({ subscriptionStatus: 'active' });
  return { op, house };
};

test('SUB-034: over the limit after a downgrade, existing residents stay and new ones are refused', async () => {
  const { op, house } = await atResidentLimit();
  const second = await seedResident(house, { rentOwed: 100 });
  expect((await callAs(op.uid, 'createInvitation', inviteInput(house.id))).errorMessage).toMatch(/supports up to 1 residents/);
  expect((await docData(`guests/${second.guestId}`)).houseId).toBe(house.id);
});

// Owner decision (2026-11-10, #225): the plan chosen at checkout sets the house type.
test('SUB-036: an Oxford switch on a traditional plan is refused and changes nothing', async () => {
  const { op, house } = await lifecycle(stripe);
  await adminDb().doc(`users/${op.uid}`).update({ 'subscriptionMetadata.status': 'active' });
  await adminDb().doc(`houses/${house.id}`).update({ subscriptionStatus: 'active' });
  const priceOf = async () => (await stripe.subscriptions.retrieve(op.subscriptionId)).items.data[0].price.id;
  const before = await priceOf();

  const res = await callAs(op.uid, 'setOxfordEnabled', { houseId: house.id, enabled: true });
  expect(res.errorCode).toBe('failed-precondition');
  expect(await priceOf()).toBe(before);
  expect((await docData(`houses/${house.id}`)).houseType).not.toBe('oxford');
  expect(await operatorMeta(op.uid)).toMatchObject({ houseType: 'traditional', tier: 'starter' });
  expect((await operatorMeta(op.uid)).oxfordEnabled).not.toBe(true);
});

test('SUB-037: adding a resident at the limit is refused', async () => {
  const { op, house } = await atResidentLimit();
  expect((await callAs(op.uid, 'createInvitation', inviteInput(house.id))).errorMessage).toMatch(/supports up to 1 residents/);
});

test('SUB-037: an unlimited tier never refuses', async () => {
  const { op } = await lifecycle(stripe);
  await adminDb().doc(`users/${op.uid}`).update({ 'subscriptionMetadata.maxResidents': null, 'subscriptionMetadata.status': 'active' });
  const house = await seedConnectedHouse(op);
  await seedResident(house);
  await seedResident(house);
  const res = await callAs(op.uid, 'createInvitation', inviteInput(house.id));
  expect(res.errorMessage).toBeUndefined();
});

// SUB-037 at each sold tier's real cap. The caps come from the catalog the functions sell from
// (functions/src/config.ts, built into functions/lib by run-payment-suite.sh), never from here,
// and the operator's maxResidents is the one the server writes when it sees the subscription.
type CatalogTier = { priceEnvVar: string; maxResidents: number | null };
type SoldTier = CatalogTier & { houseType: string; tier: string };
const FUNCTIONS_LIB = path.join(__dirname, '..', '..', '..', '..', 'functions', 'lib');
if (!fs.existsSync(path.join(FUNCTIONS_LIB, 'config.js'))) {
  throw new Error(`${FUNCTIONS_LIB} is not built: run npm run test:payments, which builds it`);
}
/* eslint-disable @typescript-eslint/no-require-imports */
const { SUBSCRIPTION_TIERS } = require(path.join(FUNCTIONS_LIB, 'config')) as {
  SUBSCRIPTION_TIERS: Record<string, Record<string, CatalogTier>>;
};
const { isTierAvailableForSale } = require(path.join(FUNCTIONS_LIB, 'util', 'tierPricing')) as {
  isTierAvailableForSale: (houseType: string, tier: string) => boolean;
};
/* eslint-enable @typescript-eslint/no-require-imports */
const SOLD: SoldTier[] = Object.entries(SUBSCRIPTION_TIERS).flatMap(([houseType, tiers]) =>
  Object.entries(tiers)
    .filter(([tier]) => isTierAvailableForSale(houseType, tier))
    .map(([tier, config]) => ({ ...config, houseType, tier })),
);
const CAPPED = SOLD.filter((t) => t.maxResidents !== null);
const UNLIMITED = SOLD.filter((t) => t.maxResidents === null);
// test.each over an empty table runs nothing and passes.
if (CAPPED.length === 0 || UNLIMITED.length === 0) {
  throw new Error(`the catalog has ${CAPPED.length} capped and ${UNLIMITED.length} unlimited sold tiers`);
}

const RESIDENT_PASSWORD = 'resident-pass-1';
const inviteFor = (houseId: string, email: string) => ({ ...inviteInput(houseId), email });
const freshEmail = () => `${uniqueId('invitee')}@rats-e2e.invalid`;

/** An operator on the tier's price, after the server has seen the subscription and written its cap. */
async function operatorOnTier(t: SoldTier) {
  const since = nowS() - 5;
  const op = await clockedOperator(stripe, { priceEnvVar: t.priceEnvVar, houseType: t.houseType, tier: t.tier });
  expect((await operatorMeta(op.uid)).maxResidents).toBeUndefined();
  await deliverType(stripe, { since, objectId: op.customerId, type: 'customer.subscription.created' });
  expect((await operatorMeta(op.uid)).maxResidents).toBe(t.maxResidents);
  const house = await seedHouse(op, { subscriptionStatus: 'trialing', houseType: t.houseType });
  // On the plan with no residents, as createHouses writes it.
  await adminDb()
    .doc(`users/${op.uid}`)
    .update({ 'subscriptionMetadata.houses': { [house.id]: { numberOfGuests: 0 } } });
  return { op, house };
}

/** A resident joins as SignUpForm does: invited, signs up with the invited email, redeems. */
async function admitResident(operatorUid: string, houseId: string): Promise<void> {
  const email = freshEmail();
  const invited = await callAs(operatorUid, 'createInvitation', inviteFor(houseId, email));
  expect(invited.errorMessage).toBeUndefined();
  const { token } = invited.data as { token: string };
  await getAuth(adminApp()).createUser({ email, password: RESIDENT_PASSWORD });
  const uid = await signIn(email, RESIDENT_PASSWORD);
  expect((await callAs(uid, 'redeemInvitation', { token })).errorMessage).toBeUndefined();
}

const residentsOf = async (uid: string, houseId: string) =>
  (await operatorMeta(uid)).houses?.[houseId]?.numberOfGuests;

test('SUB-037: the sold tiers and their caps are the documented ones', () => {
  const caps = Object.fromEntries(SOLD.map((t) => [`${t.houseType} ${t.tier}`, t.maxResidents]));
  expect(caps).toEqual({
    'traditional starter': 10,
    'traditional professional': 20,
    'traditional enterprise': null,
    'oxford standard': 15,
    'oxford plus': 25,
  });
});

test.each(CAPPED)(
  'SUB-037: $houseType $tier admits residents up to its cap, then refuses the next',
  async (t) => {
    const cap = t.maxResidents as number;
    const { op, house } = await operatorOnTier(t);
    for (let n = 1; n <= cap; n += 1) await admitResident(op.uid, house.id);
    expect(await residentsOf(op.uid, house.id)).toBe(cap);
    const over = await callAs(op.uid, 'createInvitation', inviteFor(house.id, freshEmail()));
    expect(over.errorCode).toBe('failed-precondition');
    expect(over.errorMessage).toBe(`This plan supports up to ${cap} residents. Upgrade to add more.`);
  },
);

test.each(UNLIMITED)('SUB-037: $houseType $tier never refuses, even past every capped tier', async (t) => {
  const { op, house } = await operatorOnTier(t);
  const most = Math.max(...CAPPED.map((c) => c.maxResidents as number));
  // Residents already in, as recordResidentAccepted counts them on each redeem.
  await adminDb()
    .doc(`users/${op.uid}`)
    .update({ 'subscriptionMetadata.houses': { [house.id]: { numberOfGuests: most } } });
  await admitResident(op.uid, house.id);
  expect(await residentsOf(op.uid, house.id)).toBe(most + 1);
});

test('SUB-038: deleting the account cancels an active subscription', async () => {
  const { op } = await lifecycle(stripe);
  const since = nowS() - 5;
  const res = await callAs(op.uid, 'deleteAccount', {});
  expect(res.errorMessage).toBeUndefined();
  expect((await stripe.subscriptions.retrieve(op.subscriptionId)).status).toBe('canceled');
  const res2 = await deliverType(stripe, { since, objectId: op.customerId, type: DELETED });
  expect(res2).toHaveLength(1);
});
