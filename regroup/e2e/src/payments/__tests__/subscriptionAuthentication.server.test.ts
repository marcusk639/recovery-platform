import type Stripe from 'stripe';
import { callAs } from '../harness/callables';
import { deleteOpenClocks } from '../harness/clock';
import { deliverType, lifecycle, nowS, operatorMeta } from '../harness/flows';
import { adminDb, seedOperator, SeededOperator } from '../harness/fixtures';
import { assertSafeTarget } from '../harness/guards';

// SUB-014 and SUB-015 (S4): 3-D Secure at checkout and at Reactivate, the
// server's half. The bank's challenge itself runs in the browser (Stripe.js
// handleNextAction) and has no server-side stand-in, so the "passed" leg here
// uses a SetupIntent the test confirms with a card that needs no challenge,
// tagged as the first call tags its own. The browser leg is SUB-112, still
// missing (regroup/web has no browser harness).

let stripe: Stripe;
beforeAll(async () => {
  stripe = await assertSafeTarget();
});
afterAll(() => deleteOpenClocks(stripe));

// 4000002500003155: the bank asks for authentication at setup only.
const SETUP_3DS_CARD = 'pm_card_authenticationRequiredOnSetup';
// 4000002760003184: the bank asks for authentication on every payment.
const ALWAYS_3DS_CARD = 'pm_card_authenticationRequired';

const checkout = (op: SeededOperator, paymentMethod: string, setupIntentId?: string) => ({
  user: { id: op.uid, email: op.email, subscriptionMetadata: { status: '' } },
  paymentMethod,
  houseType: 'traditional',
  tier: 'starter',
  billingInterval: 'month',
  ...(setupIntentId ? { setupIntentId } : {}),
});

const subscriptionsOf = async (email: string) => {
  const customers = await stripe.customers.list({ email, limit: 10 });
  const lists = await Promise.all(
    customers.data.map((c) => stripe.subscriptions.list({ customer: c.id, status: 'all' })),
  );
  return lists.flatMap((l) => l.data);
};

type Step = { reason: string; setupIntentId: string; clientSecret: string };

const firstCall = async (op: SeededOperator): Promise<Step> => {
  const res = await callAs(op.uid, 'createOperatorSubscription', checkout(op, SETUP_3DS_CARD));
  expect(res.errorCode).toBe('failed-precondition');
  return res.errorDetails as Step;
};

test('SUB-014: a card needing 3-D Secure at setup gets the browser step, with no subscription and the lock free', async () => {
  const op = await seedOperator({ status: '' });
  const step = await firstCall(op);

  expect(step).toMatchObject({
    reason: 'card-authentication-required',
    setupIntentId: expect.stringMatching(/^seti_/),
    clientSecret: expect.stringMatching(/^seti_.+_secret_/),
  });
  const setupIntent = await stripe.setupIntents.retrieve(step.setupIntentId);
  expect(setupIntent.status).toBe('requires_action');
  expect(setupIntent.metadata).toMatchObject({ userId: op.uid, purpose: 'regroup_checkout' });
  expect(await subscriptionsOf(op.email)).toHaveLength(0);
  // Kept for the second call.
  expect((await stripe.customers.retrieve(setupIntent.customer as string)).deleted).toBeFalsy();
  expect((await operatorMeta(op.uid)).checkoutStartedAt).toBe(0);
});

test('SUB-014: authentication not completed: the second call is refused, nothing billed, its customer deleted', async () => {
  const op = await seedOperator({ status: '' });
  const step = await firstCall(op);
  const customer = (await stripe.setupIntents.retrieve(step.setupIntentId)).customer as string;

  const res = await callAs(op.uid, 'createOperatorSubscription', checkout(op, SETUP_3DS_CARD, step.setupIntentId));

  expect(res.errorCode).toBe('failed-precondition');
  expect(res.errorMessage).toMatch(/didn't confirm this card/);
  expect(await subscriptionsOf(op.email)).toHaveLength(0);
  expect((await stripe.customers.retrieve(customer)).deleted).toBe(true);
  expect((await operatorMeta(op.uid)).checkoutStartedAt).toBe(0);
});

test("SUB-014: another operator's SetupIntent is refused and left alone", async () => {
  const owner = await seedOperator({ status: '' });
  const step = await firstCall(owner);
  const intruder = await seedOperator({ status: '' });

  const res = await callAs(intruder.uid, 'createOperatorSubscription', checkout(intruder, SETUP_3DS_CARD, step.setupIntentId));

  expect(res.errorCode).toBe('failed-precondition');
  expect(await subscriptionsOf(intruder.email)).toHaveLength(0);
  expect(await subscriptionsOf(owner.email)).toHaveLength(0);
  const customer = (await stripe.setupIntents.retrieve(step.setupIntentId)).customer as string;
  expect((await stripe.customers.retrieve(customer)).deleted).toBeFalsy();
});

// What the owner's first call leaves once their browser step succeeded: a
// customer whose default card a tagged off-session SetupIntent confirmed.
const authenticatedSetupFor = async (op: SeededOperator) => {
  const customer = await stripe.customers.create({ email: op.email, payment_method: 'pm_card_visa' });
  const paymentMethod = (await stripe.paymentMethods.list({ customer: customer.id })).data[0].id;
  await stripe.customers.update(customer.id, { invoice_settings: { default_payment_method: paymentMethod } });
  const setupIntent = await stripe.setupIntents.create({
    customer: customer.id,
    payment_method: paymentMethod,
    payment_method_types: ['card'],
    usage: 'off_session',
    confirm: true,
    metadata: { userId: op.uid, purpose: 'regroup_checkout' },
  });
  expect(setupIntent.status).toBe('succeeded');
  return { customer, paymentMethod, setupIntent };
};

test("SUB-014: another operator's authenticated SetupIntent is refused, and nothing bills either operator", async () => {
  const owner = await seedOperator({ status: '' });
  const { customer, paymentMethod, setupIntent } = await authenticatedSetupFor(owner);
  const intruder = await seedOperator({ status: '' });

  const res = await callAs(intruder.uid, 'createOperatorSubscription', checkout(intruder, paymentMethod, setupIntent.id));

  expect(res.errorCode).toBe('failed-precondition');
  expect(await subscriptionsOf(intruder.email)).toHaveLength(0);
  expect(await subscriptionsOf(owner.email)).toHaveLength(0);
  expect((await stripe.customers.retrieve(customer.id)).deleted).toBeFalsy();
  expect((await operatorMeta(intruder.uid)).checkoutStartedAt).toBe(0);
});

test('SUB-014: an authenticated SetupIntent: the second call starts the trial on its customer, once', async () => {
  const op = await seedOperator({ status: '' });
  // What the first call leaves once the browser step succeeded: a customer
  // whose default card a tagged off-session SetupIntent confirmed.
  const customer = await stripe.customers.create({ email: op.email, payment_method: 'pm_card_visa' });
  const paymentMethod = (await stripe.paymentMethods.list({ customer: customer.id })).data[0].id;
  await stripe.customers.update(customer.id, { invoice_settings: { default_payment_method: paymentMethod } });
  const setupIntent = await stripe.setupIntents.create({
    customer: customer.id,
    payment_method: paymentMethod,
    payment_method_types: ['card'],
    usage: 'off_session',
    confirm: true,
    metadata: { userId: op.uid, purpose: 'regroup_checkout' },
  });
  expect(setupIntent.status).toBe('succeeded');

  const res = await callAs(op.uid, 'createOperatorSubscription', checkout(op, paymentMethod, setupIntent.id));
  expect(res.errorMessage).toBeUndefined();

  const subscriptions = await subscriptionsOf(op.email);
  expect(subscriptions).toHaveLength(1);
  expect(subscriptions[0]).toMatchObject({ status: 'trialing', customer: customer.id });
  expect(await operatorMeta(op.uid)).toMatchObject({ status: 'trialing', customerId: customer.id });

  // Replaying the SetupIntent can't start a second plan.
  const replay = await callAs(op.uid, 'createOperatorSubscription', checkout(op, paymentMethod, setupIntent.id));
  expect(replay.errorDetails).toMatchObject({ reason: 'plan-exists' });
  expect(await subscriptionsOf(op.email)).toHaveLength(1);
});

test('SUB-015: Reactivate with a card the bank always challenges records the plan incomplete and hands back the payment step', async () => {
  const { op } = await lifecycle(stripe);
  const since = nowS() - 5;
  await stripe.subscriptions.cancel(op.subscriptionId);
  await deliverType(stripe, { since, objectId: op.customerId, type: 'customer.subscription.deleted' });
  await adminDb().doc(`users/${op.uid}`).update({ 'subscriptionMetadata.status': 'canceled' });
  const card = await stripe.paymentMethods.attach(ALWAYS_3DS_CARD, { customer: op.customerId });
  await stripe.customers.update(op.customerId, { invoice_settings: { default_payment_method: card.id } });

  const reactivate = () =>
    callAs(op.uid, 'reactivateOperatorSubscription', {
      user: { id: op.uid, subscriptionMetadata: { status: 'canceled', subscriptionId: op.subscriptionId, customerId: op.customerId } },
    });
  const res = await reactivate();
  expect(res.errorMessage).toBeUndefined();

  const result = res.data as { subscriptionMetadata: { status: string; subscriptionId: string }; paymentAction?: { clientSecret: string } };
  expect(result.subscriptionMetadata.status).toBe('incomplete');
  expect(result.paymentAction?.clientSecret).toMatch(/^pi_.+_secret_/);
  const paymentIntentId = result.paymentAction!.clientSecret.split('_secret_')[0];
  expect((await stripe.paymentIntents.retrieve(paymentIntentId)).status).toBe('requires_action');
  expect(await operatorMeta(op.uid)).toMatchObject({ status: 'incomplete', subscriptionId: result.subscriptionMetadata.subscriptionId });

  // The record names the waiting subscription: no second one can start.
  expect((await reactivate()).errorCode).toBe('failed-precondition');
  const live = (await stripe.subscriptions.list({ customer: op.customerId, status: 'all' })).data.filter(
    (s) => s.status !== 'canceled' && s.status !== 'incomplete_expired',
  );
  expect(live).toHaveLength(1);
});
