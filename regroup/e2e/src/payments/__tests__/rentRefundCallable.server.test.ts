// RENT-063: house money staff refund rent from the app (refundRentPayment, disputes
// design PR 4), against real Stripe test-mode money movement. The callable refunds
// without reverse_transfer, and the charge.refunded webhook reverses the house's share
// by the same policy as a Dashboard refund (RENT-060): the rent less only the margin.
// Run with: npm run test:payments -- rentRefundCallable
import type Stripe from 'stripe';
import { callAs } from '../harness/callables';
import { seedConnectedHouse, seedOperator, SeededHouse } from '../harness/fixtures';
import { deliverType, docData } from '../harness/flows';
import { assertSafeTarget } from '../harness/guards';
import { payRent, PaidRent, seedStaff } from '../harness/rentPayments';

// $1,000 by card: margin $7.50, Stripe's cost $29.30, fee $36.80 (RENT-060).
const RENT = 100000;
const CARD_HOUSE_RETURNS = 99250;

let stripe: Stripe;
let house: SeededHouse;

beforeAll(async () => {
  stripe = await assertSafeTarget();
  house = await seedConnectedHouse(await seedOperator());
});

/** Delivers the charge's charge.refunded events, one per refund so far. */
async function deliverRefunds(paid: PaidRent): Promise<void> {
  const count = (await stripe.refunds.list({ charge: paid.charge.id, limit: 100 })).data.length;
  await deliverType(stripe, {
    since: paid.since,
    objectId: paid.pi,
    type: 'charge.refunded',
    count,
  });
}

const reversals = async (transferId: string) =>
  (await stripe.transfers.listReversals(transferId, { limit: 100 })).data.map((r) => ({
    amount: r.amount,
    refundId: r.metadata?.refundId,
  }));

const refundAs = (uid: string, paid: PaidRent, amountCents: number, requestId: string) =>
  callAs(uid, 'refundRentPayment', { paymentId: paid.pi, amountCents, requestId });

test('RENT-063: the owner refunds $1,000 card rent in full; the webhook reverses 99250 and the rent is owed again', async () => {
  const paid = await payRent(stripe, house, RENT);

  const preview = await callAs(house.ownerUid, 'refundRentPayment', {
    paymentId: paid.pi,
    preview: true,
  });
  expect(preview.errorCode).toBeUndefined();
  expect(preview.data).toEqual({
    preview: true,
    refundableCents: RENT,
    amountCents: RENT,
    houseCostCents: CARD_HOUSE_RETURNS,
  });

  const res = await refundAs(house.ownerUid, paid, RENT, 'rent061-owner-full');
  expect(res.errorCode).toBeUndefined();
  const result = res.data as { refundId: string; houseCostCents: number; replayed: boolean };
  expect(result).toMatchObject({ houseCostCents: CARD_HOUSE_RETURNS, replayed: false });

  const refund = await stripe.refunds.retrieve(result.refundId);
  expect(refund.amount).toBe(RENT);
  expect(refund.metadata).toMatchObject({
    houseId: house.id,
    initiatedByUid: house.ownerUid,
    reason: 'requested_by_customer',
    refundRequestId: 'rent061-owner-full',
  });
  // Without reverse_transfer Stripe leaves the transfer alone; the webhook reverses it.
  expect(refund.transfer_reversal).toBeNull();
  expect(await reversals(paid.transferId)).toEqual([]);

  await deliverRefunds(paid);
  expect(await reversals(paid.transferId)).toEqual([
    { amount: CARD_HOUSE_RETURNS, refundId: result.refundId },
  ]);
  expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(RENT);
  expect(await docData(`rentRefunds/${paid.pi}_rent061-owner-full`)).toMatchObject({
    status: 'refunded',
    refundId: result.refundId,
    initiatedByUid: house.ownerUid,
    initiatedByTier: 'owner',
    houseCostCents: CARD_HOUSE_RETURNS,
  });

  // The same request again: the recorded refund, and nothing new in Stripe.
  const again = await refundAs(house.ownerUid, paid, RENT, 'rent061-owner-full');
  expect(again.data).toMatchObject({ refundId: result.refundId, replayed: true });
  expect((await stripe.refunds.list({ charge: paid.charge.id, limit: 100 })).data).toHaveLength(1);

  // Nothing is left to refund.
  const more = await refundAs(house.ownerUid, paid, 1, 'rent061-owner-more');
  expect(more.errorCode).toBe('failed-precondition');
});

test('RENT-063: a manager refunds part of it; a peer leader and the resident are refused', async () => {
  const paid = await payRent(stripe, house, RENT);
  const manager = await seedStaff(house, 'manager');
  const peer = await seedStaff(house, 'peerLeader');

  for (const uid of [peer.uid, paid.r.uid]) {
    const refused = await refundAs(uid, paid, 100, `rent061-refused-${uid.slice(-6)}`);
    expect(refused.errorCode).toBe('permission-denied');
  }
  expect((await stripe.refunds.list({ charge: paid.charge.id, limit: 100 })).data).toEqual([]);

  const over = await refundAs(manager.uid, paid, RENT + 1, 'rent061-manager-over');
  expect(over.errorCode).toBe('out-of-range');

  const res = await refundAs(manager.uid, paid, 25000, 'rent061-manager-part');
  expect(res.errorCode).toBeUndefined();
  // By hand: $250.00 × 992.50 / 1,000 = $248.125, so $248.13.
  expect(res.data).toMatchObject({ amountCents: 25000, houseCostCents: 24813 });

  await deliverRefunds(paid);
  expect((await reversals(paid.transferId)).map((r) => r.amount)).toEqual([24813]);
  expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(25000);
  // The owner is owed a notice; with no device token in the emulator it can't be
  // delivered, which is recorded as told (a retry would change nothing).
  expect(await docData(`rentRefunds/${paid.pi}_rent061-manager-part`)).toMatchObject({
    initiatedByTier: 'manager',
    ownerNoticeOwed: true,
    ownerNoticeOutcome: 'noRecipients',
  });
});
