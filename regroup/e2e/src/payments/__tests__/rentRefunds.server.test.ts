// Rent refunds against real Stripe test-mode money movement (RENT-060), and the Stripe
// behaviour #346's refund policy rests on: a destination charge with an application fee
// transfers the WHOLE charge to the house and collects the fee back separately, so up
// to the whole charge can be reversed (webhooks/houseShare.ts).
// Run with: npm run test:payments -- rentRefunds
import type Stripe from 'stripe';
import { callAs } from '../harness/callables';
import {
  seedConnectedHouse,
  seedOperator,
  seedResident,
  SeededHouse,
  SeededResident,
} from '../harness/fixtures';
import { deliver } from '../harness/eventPump';
import { deliverType, docData, nowS } from '../harness/flows';
import { assertSafeTarget, LOCAL_CONNECT_ACCOUNT_FILE, readConfigFile } from '../harness/guards';
import { confirmWithCard, paymentIntentId } from '../harness/payWithTestCard';
import { waitFor } from '../harness/waitFor';

const SUCCEEDED = 'payment_intent.succeeded';
const REFUNDED = 'charge.refunded';

// $1,000 by card, by hand: margin 0.75% = $7.50; Stripe's cost 2.9% + $0.30 = $29.30;
// fee $36.80. On a refund the house gives back the rent less only the margin.
const RENT = 100000;
const CARD_FEE = 3680;
const CARD_MARGIN = 750;
const CARD_HOUSE_RETURNS = RENT - CARD_MARGIN; // 99250, $992.50

let stripe: Stripe;
let house: SeededHouse;

beforeAll(async () => {
  stripe = await assertSafeTarget();
  house = await seedConnectedHouse(await seedOperator());
});

type PaidRent = { r: SeededResident; pi: string; charge: Stripe.Charge; transferId: string; since: number };

// Stripe's test bank account that succeeds (docs.stripe.com/payments/ach-direct-debit/accept-a-payment).
const TEST_BANK = { routing_number: '110000000', account_number: '000123456789', account_holder_type: 'individual' } as const;

/** What the Payment Sheet does with a bank account: confirms with an accepted mandate. */
const confirmWithBank = async (pi: string) => {
  const confirmed = await stripe.paymentIntents.confirm(pi, {
    payment_method_data: {
      type: 'us_bank_account',
      us_bank_account: TEST_BANK,
      billing_details: { name: 'Test Resident' },
    },
    mandate_data: { customer_acceptance: { type: 'offline' } },
  });
  // Without Financial Connections Stripe verifies the account by microdeposit; SM11AA is
  // its test descriptor code.
  if (confirmed.next_action?.type === 'verify_with_microdeposits') {
    await stripe.paymentIntents.verifyMicrodeposits(pi, { descriptor_code: 'SM11AA' });
  }
};

/** A resident pays `amount` through createPaymentIntent, as the app does, and the webhook applies it. */
async function pay(amount: number, method: 'card' | 'us_bank_account' = 'card'): Promise<PaidRent> {
  const r = await seedResident(house, { rentOwed: amount });
  const since = nowS() - 5;
  const res = await callAs(r.uid, 'createPaymentIntent', {
    guestId: r.guestId,
    houseId: r.houseId,
    amount,
    idempotencyKey: `${r.guestId}-${r.houseId}-${new Date().toISOString().slice(0, 10)}-${amount}`,
    paymentMethodType: method,
  });
  if (res.errorCode) throw new Error(`createPaymentIntent: ${res.errorCode}: ${res.errorMessage}`);
  const secret = (res.data as { clientSecret: string }).clientSecret;
  const pi = paymentIntentId(secret);
  if (method === 'card') await confirmWithCard(stripe, secret, 'pm_card_visa');
  else await confirmWithBank(pi);
  // ACH sits in processing until the sandbox settles it.
  await waitFor(
    () => stripe.paymentIntents.retrieve(pi),
    (i) => i.status === 'succeeded',
    method === 'card' ? 30000 : 240000,
  );
  await deliverType(stripe, { since, objectId: pi, type: SUCCEEDED });
  expect((await docData(`guests/${r.guestId}`)).rentOwed).toBe(0);
  const intent = await stripe.paymentIntents.retrieve(pi);
  // The transfer appears a moment after the charge succeeds.
  const charge = await waitFor(
    () => stripe.charges.retrieve(intent.latest_charge as string),
    (c) => typeof c.transfer === 'string',
  );
  return { r, pi, charge, transferId: charge.transfer as string, since };
}

/**
 * Refunds part or all of the payment, as the Dashboard does, then delivers its
 * charge.refunded. Waits for one event per refund so far, so a new refund's event is
 * never mistaken for an earlier one's (those are already done and are ignored).
 */
async function refund(paid: PaidRent, amount?: number): Promise<Stripe.Event> {
  const before = (await stripe.refunds.list({ charge: paid.charge.id, limit: 100 })).data.length;
  const created = await stripe.refunds.create({
    payment_intent: paid.pi,
    ...(amount ? { amount } : {}),
  });
  // The webhook reverses only settled refunds: a test-mode card refund settles at once, ACH later.
  await waitFor(
    () => stripe.refunds.retrieve(created.id),
    (r) => r.status === 'succeeded',
    240000,
  );
  const events = await deliverType(stripe, {
    since: paid.since,
    objectId: paid.pi,
    type: REFUNDED,
    count: before + 1,
  });
  return events[events.length - 1];
}

/** Each reversal's amount and the refund it names, smallest first (two can share a second). */
const reversals = async (transferId: string) =>
  (await stripe.transfers.listReversals(transferId, { limit: 100 })).data
    .sort((a, b) => a.amount - b.amount)
    .map((r) => ({ amount: r.amount, reason: r.metadata?.reason, refundId: r.metadata?.refundId }));
const refundIds = async (paid: PaidRent) =>
  (await stripe.refunds.list({ charge: paid.charge.id, limit: 100 })).data.map((r) => r.id).sort();
const reversedTotal = async (transferId: string) =>
  (await reversals(transferId)).reduce((sum, r) => sum + r.amount, 0);
const rentOwed = async (r: SeededResident) => (await docData(`guests/${r.guestId}`)).rentOwed;

test('RENT-060 (#346): a destination charge transfers the whole charge to the house and takes the fee back separately', async () => {
  const { pi, charge, transferId } = await pay(RENT);
  expect(charge.amount).toBe(RENT);
  expect(charge.application_fee_amount).toBe(CARD_FEE);
  // Stripe copies the intent's metadata onto the charge: the margin travels with it.
  expect(charge.metadata.platformMarginCents).toBe(String(CARD_MARGIN));

  const transfer = await stripe.transfers.retrieve(transferId);
  expect(transfer.amount).toBe(RENT);
  expect(transfer.destination).toBe(readConfigFile(LOCAL_CONNECT_ACCOUNT_FILE));
  expect(transfer.amount_reversed).toBe(0);
  const fee = await waitFor(
    // The fee's own `charge` is the house's payment; the rent charge is its originating transaction.
    async () =>
      (await stripe.applicationFees.list({ created: { gte: charge.created - 60 }, limit: 100 })).data.filter(
        (f) => f.originating_transaction === charge.id,
      ),
    (found) => found.length > 0,
  );
  expect(fee.map((f) => f.amount)).toEqual([CARD_FEE]);
  expect((await stripe.paymentIntents.retrieve(pi)).transfer_data?.destination).toBe(
    transfer.destination,
  );
});

test('RENT-060: a full refund takes back the rent less the margin, once, and puts the rent back owed', async () => {
  const paid = await pay(RENT);
  await refund(paid);

  const [refundId] = await refundIds(paid);
  expect(await reversals(paid.transferId)).toEqual([
    { amount: CARD_HOUSE_RETURNS, reason: 'refund', refundId },
  ]);
  expect(await rentOwed(paid.r)).toBe(RENT);
  expect((await docData(`payments/${paid.pi}`)).refundedAmountCents).toBe(RENT);
});

test('RENT-060: the same refund under a new event id reverses nothing more and restores nothing more', async () => {
  const paid = await pay(RENT);
  const event = await refund(paid);
  // A new id gets past the per-event claim, so only the reversal's refundId and the
  // payment's refundRestoredCents can stop a second reversal and a second restore.
  expect((await deliver({ ...event, id: `${event.id}_again` })).status).toBe(200);
  expect(await reversals(paid.transferId)).toHaveLength(1);
  expect(await reversedTotal(paid.transferId)).toBe(CARD_HOUSE_RETURNS);
  expect(await rentOwed(paid.r)).toBe(RENT);
});

test('RENT-060: a partial refund, then a second that completes it, reverse exactly the rent less the margin', async () => {
  const paid = await pay(RENT);

  await refund(paid, 33333);
  // By hand: $333.33 × 992.50 / 1,000 = 330.830025, so $330.83.
  expect((await reversals(paid.transferId)).map((r) => r.amount)).toEqual([33083]);
  expect(await rentOwed(paid.r)).toBe(33333);
  expect((await docData(`payments/${paid.pi}`)).refundedAmountCents).toBe(33333);

  await refund(paid, RENT - 33333);
  // The rest of the $992.50: 99250 − 33083.
  expect((await reversals(paid.transferId)).map((r) => r.amount)).toEqual([33083, 66167]);
  expect((await reversals(paid.transferId)).map((r) => r.refundId).sort()).toEqual(await refundIds(paid));
  expect(await rentOwed(paid.r)).toBe(RENT);
  expect((await docData(`payments/${paid.pi}`)).refundedAmountCents).toBe(RENT);
});

test('RENT-060: two small partial refunds are reversed by running total, not rounded one by one', async () => {
  const paid = await pay(RENT);
  // By hand: $2.00 × 0.9925 = $1.985, so $1.99. The second $2.00 brings the total to
  // $4.00 × 0.9925 = $3.97, so it reverses $1.98: rounding each alone would take $3.98.
  await refund(paid, 200);
  await refund(paid, 200);
  expect((await reversals(paid.transferId)).map((r) => r.amount)).toEqual([198, 199]);
  expect(await reversedTotal(paid.transferId)).toBe(397);
  expect(await rentOwed(paid.r)).toBe(400);
});

// $500 by ACH, by hand: margin flat $2.00; Stripe's cost 0.8% = $4.00 (cap $5); fee $6.00.
// The house gives back $498.00 (runbook RG-P0-2).
test(
  'RENT-060: an ACH payment refunded in full takes back the rent less the margin',
  async () => {
    const paid = await pay(50000, 'us_bank_account');
    expect(paid.charge.application_fee_amount).toBe(600);
    expect(paid.charge.metadata.platformMarginCents).toBe('200');
    expect((await stripe.transfers.retrieve(paid.transferId)).amount).toBe(50000);
    await refund(paid);
    expect(await reversedTotal(paid.transferId)).toBe(49800);
    expect(await rentOwed(paid.r)).toBe(50000);
  },
  420000,
);
