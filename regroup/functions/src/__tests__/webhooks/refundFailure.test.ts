// A rent refund that fails after it was made (refund.failed, or
// charge.refund.updated with a failed or canceled refund), app or Dashboard:
// the house gets back exactly what was reversed for it, the resident's
// restored balance comes off again, the app's audit record says
// refund_failed, and the owners are told once, without the resident's name.
// Every step keyed by the refund id, so a repeated event changes nothing.
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(jest.fn(), {
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
      serverTimestamp: () => '__ts__',
    },
  }),
}));
// The owners' push is injected; the real one loads messaging at import.
jest.mock('../../util/staffDelivery', () => ({ deliverToStaff: jest.fn() }));
jest.mock('../../util/staffRecipients', () => ({ houseOwnerRecipients: jest.fn() }));

import { handleRefundFailed, type TellOwners } from '../../webhooks/refundFailure';
import { refundFailureNoticeFor } from '../../webhooks/refundFailureNotice';
import { ctx, fakeDb, fakeStripe, paidAndRestored } from './refundFailureFakes';

const APP_META = { paymentId: 'pi_1', refundRequestId: 'req-00001', houseId: 'house_1' };

function setup(docs = paidAndRestored()) {
  const { stripe, state, reverse } = fakeStripe();
  const db = fakeDb(docs);
  const tellOwners = jest.fn<ReturnType<TellOwners>, Parameters<TellOwners>>(async () => ({
    outcome: 'sent' as const,
    sent: 1,
  }));
  const run = (id = 're_1') => handleRefundFailed({ id }, { stripe, db, ctx, tellOwners });
  return { stripe, state, reverse, db, docs, tellOwners, run };
}

describe('handleRefundFailed', () => {
  it('an app refund that succeeded, was reversed, then failed: the house gets 99250 back and the rent comes off again', async () => {
    const t = setup({
      ...paidAndRestored(),
      'rentRefunds/pi_1_req-00001': { refundId: 're_1', status: 'refunded', amountCents: 100000 },
    });
    t.state.refunds.push({
      id: 're_1',
      amount: 100000,
      status: 'failed',
      created: 1,
      failure_reason: 'expired_or_canceled_card',
      metadata: APP_META,
    });
    t.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });

    await t.run();

    expect(t.state.created).toEqual([
      {
        params: {
          amount: 99250,
          currency: 'usd',
          destination: 'acct_house',
          transfer_group: 'refund-payback-ch_1',
          metadata: { reason: 'refund_failed', refundId: 're_1', chargeId: 'ch_1' },
        },
        key: 'refund-payback-re_1',
      },
    ]);
    expect(t.docs['guests/g1'].rentOwed).toBe(0);
    expect(t.docs['payments/pi_1']).toMatchObject({
      refundRestoredCents: 0,
      refundedAmountCents: 0,
      refundFailures: {
        re_1: {
          amountCents: 100000,
          refundStatus: 'failed',
          failureReason: 'expired_or_canceled_card',
          rentTakenBackCents: 100000,
          houseReturnedCents: 99250,
          noticeSent: true,
        },
      },
    });
    expect(t.docs['rentRefunds/pi_1_req-00001']).toMatchObject({
      status: 'refund_failed',
      refundStatus: 'failed',
      refundFailureReason: 'expired_or_canceled_card',
    });
    expect(t.tellOwners).toHaveBeenCalledTimes(1);
    expect(t.tellOwners).toHaveBeenCalledWith('house_1', null, {
      amountCents: 100000,
      returnedCents: 99250,
      returnedPaid: true,
      takenBackCents: 100000,
    });
  });

  it('a repeated or duplicate event (refund.failed, then charge.refund.updated) changes nothing more', async () => {
    const t = setup();
    t.state.refunds.push({
      id: 're_1',
      amount: 100000,
      status: 'failed',
      created: 1,
      metadata: APP_META,
    });
    t.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });

    await t.run();
    await t.run();
    await t.run();

    expect(t.state.created).toHaveLength(1);
    expect(t.docs['guests/g1'].rentOwed).toBe(0);
    expect(t.tellOwners).toHaveBeenCalledTimes(1);
  });

  it('a pending (ACH) refund that failed before any reversal: nothing to pay back, the rent still comes off', async () => {
    const t = setup();
    t.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });

    await t.run();

    expect(t.stripe.transfers.create).not.toHaveBeenCalled();
    expect(t.docs['guests/g1'].rentOwed).toBe(0);
    expect(t.tellOwners).toHaveBeenCalledWith(
      'house_1',
      null,
      expect.objectContaining({ returnedCents: 0 }),
    );
  });

  it('one partial refund of two fails: only its reversal comes back and only its rent comes off', async () => {
    const t = setup(paidAndRestored(50000));
    t.state.refunds.push(
      { id: 're_1', amount: 30000, status: 'failed', created: 1 },
      { id: 're_2', amount: 20000, status: 'succeeded', created: 2 },
    );
    t.reverse('tr_1', 29775, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
    t.reverse('tr_1', 19850, { reason: 'refund', refundId: 're_2', chargeId: 'ch_1' });

    await t.run('re_1');

    expect(t.state.created.map((c) => c.params.amount)).toEqual([29775]);
    expect(t.docs['guests/g1'].rentOwed).toBe(20000);
    expect(t.docs['payments/pi_1']).toMatchObject({
      refundRestoredCents: 20000,
      refundedAmountCents: 20000,
    });
  });

  it('a Dashboard refund made with reverse_transfer: the reversal Stripe made comes back', async () => {
    const t = setup();
    const stripeMade = t.reverse('tr_1', 100000, {});
    t.state.refunds.push({
      id: 're_1',
      amount: 100000,
      status: 'failed',
      created: 1,
      transfer_reversal: stripeMade.id,
    });

    await t.run();

    expect(t.state.created.map((c) => c.params.amount)).toEqual([100000]);
  });

  it('a canceled refund counts as failed; a succeeded or pending one is left alone', async () => {
    const t = setup();
    t.state.refunds.push(
      { id: 're_ok', amount: 1000, status: 'succeeded', created: 1 },
      { id: 're_wait', amount: 1000, status: 'pending', created: 2 },
      { id: 're_x', amount: 100000, status: 'canceled', created: 3 },
    );
    await t.run('re_ok');
    await t.run('re_wait');
    expect(t.tellOwners).not.toHaveBeenCalled();
    expect(t.docs['guests/g1'].rentOwed).toBe(100000);

    await t.run('re_x');
    expect(t.tellOwners).toHaveBeenCalledTimes(1);
  });

  it('a push that fails releases the claim and fails the event; the retry tells them once', async () => {
    const t = setup();
    t.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });
    t.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
    t.tellOwners.mockResolvedValueOnce({ outcome: 'failed', failed: 1 });

    await expect(t.run()).rejects.toThrow(/not delivered/);
    expect(t.docs['payments/pi_1'].refundFailures.re_1.noticeClaimedAt).toBeNull();

    await t.run();
    expect(t.tellOwners).toHaveBeenCalledTimes(2);
    expect(t.state.created).toHaveLength(1);
    expect(t.docs['guests/g1'].rentOwed).toBe(0);
  });

  it('a notice another delivery is sending holds this one (it fails, for a retry)', async () => {
    const docs = paidAndRestored();
    docs['payments/pi_1'].refundFailures = {
      re_1: {
        amountCents: 100000,
        rentTakenBackCents: 100000,
        houseReturnedCents: 0,
        noticeClaimedAt: Date.now(),
      },
    };
    const t = setup(docs);
    t.state.refunds.push({ id: 're_1', amount: 100000, status: 'failed', created: 1 });

    await expect(t.run()).rejects.toThrow(/held/);
    expect(t.tellOwners).not.toHaveBeenCalled();
  });

  it("ignores a connected account's refund Stripe can't find", async () => {
    const t = setup();
    t.state.missing = true;
    await handleRefundFailed(
      { id: 're_1' },
      { stripe: t.stripe, db: t.db, ctx: { ...ctx, account: 'acct_x' }, tellOwners: t.tellOwners },
    );
    expect(t.tellOwners).not.toHaveBeenCalled();
    await expect(t.run()).rejects.toThrow(/No such refund/);
  });
});

describe('refundFailureNoticeFor', () => {
  it('names amounts and support, never the resident', () => {
    const { title, body } = refundFailureNoticeFor({
      amountCents: 50000,
      returnedCents: 49625,
      returnedPaid: true,
      takenBackCents: 50000,
      paidOn: 'Nov 3',
      supportEmail: 'admin@regroup-app.com',
    });
    expect(title).toBe('Refund failed');
    expect(body).toBe(
      "The $500.00 refund of the Nov 3 payment didn't reach the resident, so the money went back to Regroup. " +
        'The $496.25 taken from your balance for it has been returned. ' +
        "The $500.00 put back on the resident's rent balance has come off again. " +
        'Refund the resident another way, or contact Regroup support at admin@regroup-app.com.',
    );
  });
});
