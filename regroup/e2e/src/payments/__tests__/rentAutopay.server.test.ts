/**
 * Off-session autopay: scheduledRentCollection charges each autopay resident's saved card
 * into the house's Connect account, records the attempt in rent-collection-attempts before
 * charging, and leaves the ledger (rentOwed, payments/{id}) to the payment_intent.succeeded
 * webhook. Its Stripe idempotency key is `auto-rent-${guestId}-${day}` (UTC).
 *
 * Nothing in production writes a guest's stripeCustomerId yet (the job's header says so),
 * so these seed it as the job's header says autopay must: a customer whose metadata.userId
 * is the resident's uid, with the card attached to it.
 */
import type Stripe from 'stripe';
import { deliver, fetchEvents } from '../harness/eventPump';
import {
  adminDb,
  seedConnectedHouse,
  seedOperator,
  seedResident,
  SeededResident,
} from '../harness/fixtures';
import { assertSafeTarget, LOCAL_CONNECT_ACCOUNT_FILE, readConfigFile } from '../harness/guards';
import { runScheduledJob, triggerScheduledJob } from '../harness/scheduledJob';
import { waitFor } from '../harness/waitFor';

const JOB = 'scheduledRentCollection';
const OWED = 15000;

let stripe: Stripe;
const seeded: string[] = [];
const nowS = () => Math.floor(Date.now() / 1000);

beforeAll(async () => {
  stripe = await assertSafeTarget();
});

// The job charges every autopay guest in the emulator; switch these off so a later test's
// run sees only its own resident.
afterEach(async () => {
  await Promise.all(
    seeded.splice(0).map((id) => adminDb().doc(`guests/${id}`).update({ autoPayEnabled: false })),
  );
});

type Autopay = { resident: SeededResident; customer: string; houseId: string };

async function autopayResident(): Promise<Autopay> {
  const house = await seedConnectedHouse(await seedOperator());
  const resident = await seedResident(house, { rentOwed: OWED });
  const customer = await stripe.customers.create({
    email: resident.email,
    metadata: { userId: resident.uid },
  });
  const card = await stripe.paymentMethods.attach('pm_card_visa', { customer: customer.id });
  await adminDb().doc(`guests/${resident.guestId}`).update({
    autoPayEnabled: true,
    stripeCustomerId: customer.id,
    defaultPaymentMethodId: card.id,
  });
  seeded.push(resident.guestId);
  return { resident, customer: customer.id, houseId: house.id };
}

const intentsFor = async (customer: string) =>
  (await stripe.paymentIntents.list({ customer, limit: 10 })).data;
const attemptsFor = async (guestId: string) =>
  (await adminDb().collection('rent-collection-attempts').where('guestId', '==', guestId).get())
    .docs;
const rentOwed = async (guestId: string) =>
  (await adminDb().doc(`guests/${guestId}`).get()).get('rentOwed');

test('autopay charges the balance once, in USD into the house account, and the webhook applies it once', async () => {
  const { resident, customer, houseId } = await autopayResident();
  const since = nowS() - 5;
  await runScheduledJob(JOB);

  const intents = await intentsFor(customer);
  expect(intents).toHaveLength(1);
  const [intent] = intents;
  expect(intent).toMatchObject({
    amount: OWED,
    currency: 'usd',
    status: 'succeeded',
    transfer_data: { destination: readConfigFile(LOCAL_CONNECT_ACCOUNT_FILE) },
    metadata: { guestId: resident.guestId, houseId, guestUserId: resident.uid },
  });
  expect(intent.application_fee_amount).toBeGreaterThan(0);

  const attempts = await attemptsFor(resident.guestId);
  expect(attempts).toHaveLength(1);
  expect(attempts[0].data()).toMatchObject({
    amountCents: OWED,
    houseId,
    status: 'charged',
    paymentIntentId: intent.id,
    source: JOB,
    needsReconciliation: false,
  });
  expect(intent.metadata.rentAttemptId).toBe(attempts[0].id);

  const [succeeded] = await fetchEvents(stripe, {
    since,
    objectId: intent.id,
    types: ['payment_intent.succeeded'],
  });
  expect((await deliver(succeeded)).status).toBe(200);
  expect(
    await waitFor(
      () => rentOwed(resident.guestId),
      (owed) => owed === 0,
    ),
  ).toBe(0);
  const payment = (await adminDb().doc(`payments/${intent.id}`).get()).data();
  expect(payment).toMatchObject({
    amount: OWED,
    currency: 'usd',
    rentApplied: true,
    guestId: resident.guestId,
    houseId,
  });

  // The same day again, now paid: nothing is due, so nothing is charged or recorded.
  await runScheduledJob(JOB);
  expect(await intentsFor(customer)).toHaveLength(1);
  expect(await attemptsFor(resident.guestId)).toHaveLength(1);
  expect(await rentOwed(resident.guestId)).toBe(0);
});

test('a second run on the same day, before the payment event lands, does not charge the card again', async () => {
  const { resident, customer } = await autopayResident();
  await runScheduledJob(JOB);
  expect(await intentsFor(customer)).toHaveLength(1);

  const [first] = await intentsFor(customer);

  // The balance is still owed (the webhook writes it), and the first attempt is `charged`,
  // which is not in flight, so today the job tries again with the same day's idempotency
  // key. Stripe refuses that (the new attempt id makes the parameters differ), so the run
  // fails (500) and leaves a needsReconciliation attempt behind; once rentAttempts.ts
  // counts unreconciled `charged` attempts as in flight, the run skips the guest (200).
  // Either way the job must have run, and the money outcome below must hold.
  const second = await triggerScheduledJob(JOB);
  expect([200, 500]).toContain(second);

  expect((await intentsFor(customer)).map((intent) => intent.id)).toEqual([first.id]);
  const charged = (await attemptsFor(resident.guestId)).filter(
    (doc) => doc.get('status') === 'charged',
  );
  expect(charged.map((doc) => doc.get('paymentIntentId'))).toEqual([first.id]);
  expect(await rentOwed(resident.guestId)).toBe(OWED);
});
