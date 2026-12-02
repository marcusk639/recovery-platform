// RENT-061: a refund that fails after it was made, or settles after it was pending,
// against real Stripe test-mode money movement. Stripe's async-refund test cards
// (docs.stripe.com/testing#refunds) stand in for ACH: test mode has no bank account
// whose refund fails, and the server path is the same for both (refund.failed,
// charge.refund.updated). Each test waits minutes for Stripe to move the refund.
// Run with: npm run test:payments -- rentRefundFailure
import type Stripe from 'stripe';
import { callAs } from '../harness/callables';
import { seedConnectedHouse, seedOperator, SeededHouse } from '../harness/fixtures';
import { deliverType, docData } from '../harness/flows';
import { assertSafeTarget } from '../harness/guards';
import { payRent, PaidRent, seedStaff } from '../harness/rentPayments';
import { runPaybackRetry } from '../harness/paybackRetry';
import { topUpAvailableBalance } from '../harness/platformBalance';
import { waitFor } from '../harness/waitFor';

// $1,000 by card: margin $7.50, so the house returns 99250 (RENT-060).
const RENT = 100000;
const CARD_HOUSE_RETURNS = 99250;
const STRIPE_MOVES_IT_MS = 10 * 60 * 1000;
const TEST_MS = 20 * 60 * 1000;

let stripe: Stripe;
let house: SeededHouse;

beforeAll(async () => {
  stripe = await assertSafeTarget();
  house = await seedConnectedHouse(await seedOperator());
});

const reversalsOn = async (transferId: string) =>
  (await stripe.transfers.listReversals(transferId, { limit: 100 })).data.map((r) => ({
    amount: r.amount,
    refundId: r.metadata?.refundId,
  }));

const paybacksFor = async (chargeId: string) =>
  (await stripe.transfers.list({ transfer_group: `refund-payback-${chargeId}`, limit: 100 })).data;

const refundsOf = async (paid: PaidRent) =>
  (await stripe.refunds.list({ charge: paid.charge.id, limit: 100 })).data.length;

async function refund(uid: string, paid: PaidRent, requestId: string): Promise<string> {
  const res = await callAs(uid, 'refundRentPayment', {
    paymentId: paid.pi,
    amountCents: RENT,
    requestId,
  });
  expect(res.errorCode).toBeUndefined();
  return (res.data as { refundId: string }).refundId;
}

test(
  'RENT-061: a refund that fails after its reversal pays the house back and takes the rent off again',
  async () => {
    const paid = await payRent(stripe, house, RENT, 'card', 'pm_card_refundFail');
    const manager = await seedStaff(house, 'manager');
    const refundId = await refund(manager.uid, paid, 'rent061-fail-first');
    await deliverType(stripe, { since: paid.since, objectId: paid.pi, type: 'charge.refunded' });
    expect(await reversalsOn(paid.transferId)).toEqual([{ amount: CARD_HOUSE_RETURNS, refundId }]);
    expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(RENT);

    // The issuer sends it back a few minutes later.
    await waitFor(
      () => stripe.refunds.retrieve(refundId),
      (r) => r.status === 'failed',
      STRIPE_MOVES_IT_MS,
    );
    await deliverType(stripe, { since: paid.since, objectId: refundId, type: 'refund.failed' });

    // Stripe's side: the refund is back in the platform balance, the reversal stays.
    const charge = await stripe.charges.retrieve(paid.charge.id);
    expect(charge.amount_refunded).toBe(0);
    expect((await stripe.transfers.retrieve(paid.transferId)).amount_reversed).toBe(
      CARD_HOUSE_RETURNS,
    );
    // Ours, at once whatever the platform's balance: the rent comes off again,
    // the audit record says refund_failed, and the payback is recorded owed
    // (paid already only if the sandbox's available balance covered it).
    expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(0);
    const owed = await docData(`refundPaybacks/${refundId}`);
    expect(owed).toMatchObject({
      amountCents: CARD_HOUSE_RETURNS,
      idempotencyKey: `refund-payback-${refundId}`,
    });
    if (owed.status === 'owed') {
      // The owner's choice: the hourly retry pays it once the balance allows.
      expect(await paybacksFor(paid.charge.id)).toEqual([]);
      expect(owed.lastErrorCode).toBe('balance_insufficient');
      await topUpAvailableBalance(stripe, CARD_HOUSE_RETURNS);
      await runPaybackRetry();
      await runPaybackRetry();
    }
    // The house is paid back exactly that, once, to its own account.
    const paybacks = await paybacksFor(paid.charge.id);
    expect(paybacks.map((t) => [t.amount, t.destination, t.metadata?.refundId])).toEqual([
      [CARD_HOUSE_RETURNS, charge.transfer_data?.destination, refundId],
    ]);
    expect(await docData(`refundPaybacks/${refundId}`)).toMatchObject({
      status: 'paid',
      amountCents: CARD_HOUSE_RETURNS,
      paybackTransferId: paybacks[0].id,
    });
    expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(0);
    expect(await docData(`rentRefunds/${paid.pi}_rent061-fail-first`)).toMatchObject({
      status: 'refund_failed',
      refundStatus: 'failed',
    });
    // The owners are owed a notice; with no device token in the emulator nobody
    // is reachable, which is recorded as told (a retry would change nothing).
    expect((await docData(`payments/${paid.pi}`)).refundFailures?.[refundId]).toMatchObject({
      amountCents: RENT,
      houseReturnedCents: CARD_HOUSE_RETURNS,
      rentTakenBackCents: RENT,
      noticeSent: true,
      noticeOutcome: 'noRecipients',
    });

    // charge.refund.updated reports it too (succeeded, then failed): nothing more.
    await deliverType(stripe, {
      since: paid.since,
      objectId: refundId,
      type: 'charge.refund.updated',
      count: 2,
    });
    expect(await paybacksFor(paid.charge.id)).toHaveLength(1);
    expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(0);

    // Refunded again: the house still returns its whole share, the part the
    // transfer no longer holds from the payback.
    const preview = await callAs(manager.uid, 'refundRentPayment', {
      paymentId: paid.pi,
      preview: true,
    });
    expect(preview.data).toMatchObject({
      refundableCents: RENT,
      houseCostCents: CARD_HOUSE_RETURNS,
    });
    const again = await refund(manager.uid, paid, 'rent061-fail-again');
    await deliverType(stripe, {
      since: paid.since,
      objectId: paid.pi,
      type: 'charge.refunded',
      count: await refundsOf(paid),
    });
    expect((await reversalsOn(paid.transferId)).filter((r) => r.refundId === again)).toEqual([
      { amount: RENT - CARD_HOUSE_RETURNS, refundId: again },
    ]);
    expect(await reversalsOn(paybacks[0].id)).toEqual([
      { amount: CARD_HOUSE_RETURNS - (RENT - CARD_HOUSE_RETURNS), refundId: again },
    ]);
    expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(RENT);
  },
  TEST_MS,
);

test(
  'RENT-061: a pending refund is not reversed until charge.refund.updated says it succeeded',
  async () => {
    const paid = await payRent(stripe, house, RENT, 'card', 'pm_card_pendingRefund');
    const refundId = await refund(house.ownerUid, paid, 'rent061-pending');
    expect((await stripe.refunds.retrieve(refundId)).status).toBe('pending');
    await deliverType(stripe, { since: paid.since, objectId: paid.pi, type: 'charge.refunded' });
    expect(await reversalsOn(paid.transferId)).toEqual([]);
    expect((await docData(`guests/${paid.r.guestId}`)).rentOwed).toBe(RENT);

    await waitFor(
      () => stripe.refunds.retrieve(refundId),
      (r) => r.status === 'succeeded',
      STRIPE_MOVES_IT_MS,
    );
    // The handler reads the refund live, so whichever update arrives first does it.
    await deliverType(stripe, {
      since: paid.since,
      objectId: refundId,
      type: 'charge.refund.updated',
    });
    expect(await reversalsOn(paid.transferId)).toEqual([{ amount: CARD_HOUSE_RETURNS, refundId }]);
    expect(await paybacksFor(paid.charge.id)).toEqual([]);
  },
  TEST_MS,
);
