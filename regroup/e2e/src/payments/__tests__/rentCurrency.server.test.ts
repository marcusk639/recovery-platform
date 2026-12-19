/**
 * rentOwed is USD cents. createPaymentIntent charges only USD (payments.ts SUPPORTED_CURRENCY),
 * and the payment_intent.succeeded handler refuses to apply any other currency to the ledger:
 * Stripe amounts are in the currency's smallest unit, so ¥5000 would otherwise clear $50 of rent.
 */
import type Stripe from 'stripe';
import { callAs } from '../harness/callables';
import { deliver, fetchEvents } from '../harness/eventPump';
import { adminDb, seedConnectedHouse, seedOperator, seedResident } from '../harness/fixtures';
import { assertSafeTarget } from '../harness/guards';
import { waitFor } from '../harness/waitFor';

let stripe: Stripe;
const nowS = () => Math.floor(Date.now() / 1000);
const OWED = 15000;

beforeAll(async () => {
  stripe = await assertSafeTarget();
});

const rentOwed = async (guestId: string) => (await adminDb().doc(`guests/${guestId}`).get()).get('rentOwed');

test('createPaymentIntent refuses a currency other than USD', async () => {
  const house = await seedConnectedHouse(await seedOperator());
  const resident = await seedResident(house, { rentOwed: OWED });
  const res = await callAs(resident.uid, 'createPaymentIntent', {
    amount: 5000,
    currency: 'eur',
    guestId: resident.guestId,
    houseId: house.id,
  });
  expect(res.errorCode).toBe('invalid-argument');
});

test('a non-USD payment is recorded for reconciliation and never applied to the rent balance', async () => {
  const house = await seedConnectedHouse(await seedOperator());
  const resident = await seedResident(house, { rentOwed: OWED });
  const since = nowS() - 5;
  // Made directly, as the Dashboard or another integration could: the callable can't make one.
  const intent = await stripe.paymentIntents.create({
    amount: 5000,
    currency: 'jpy',
    payment_method: 'pm_card_visa',
    confirm: true,
    automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
    metadata: { guestId: resident.guestId, houseId: house.id, guestUserId: resident.uid },
  });
  expect(intent).toMatchObject({ status: 'succeeded', currency: 'jpy' });

  const [event] = await fetchEvents(stripe, { since, objectId: intent.id, types: ['payment_intent.succeeded'] });
  // The refusal is permanent: answered 200 and marked done, so Stripe doesn't retry for days.
  expect((await deliver(event)).status).toBe(200);
  const marker = await waitFor(
    async () => (await adminDb().doc(`webhookEvents/${event.id}`).get()).data()?.status,
    (status) => status === 'done',
  );
  expect(marker).toBe('done');

  const payment = (await adminDb().doc(`payments/${intent.id}`).get()).data();
  expect(payment).toMatchObject({
    amountMinorUnits: 5000,
    currency: 'jpy',
    rentApplied: false,
    needsManualReconciliation: true,
    refusedReason: 'unsupported_currency',
    reconciledAt: null,
    guestId: resident.guestId,
    houseId: house.id,
  });
  expect(payment?.amount).toBeUndefined();
  expect(await rentOwed(resident.guestId)).toBe(OWED);
});
