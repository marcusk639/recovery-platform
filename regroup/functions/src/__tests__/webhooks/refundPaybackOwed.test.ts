// A failed refund's payback that Stripe won't make yet (the platform's
// available balance is short) is owed, not a failed event (owner decision
// 2026-12-02, "Split them"): the resident's balance, the audit record and the
// owners' push happen at once, the payback is recorded owed, and the hourly
// retry pays it once. Until then a later refund or dispute on the charge takes
// its share from the owed payback instead of a reversal, so the house's share
// is never taken twice.
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };
jest.mock('firebase-functions', () => ({ logger: mockLogger }));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(jest.fn(), {
    FieldValue: {
      increment: (n: number) => ({ __increment: n }),
      serverTimestamp: () => '__ts__',
    },
  }),
}));
jest.mock('../../util/staffDelivery', () => ({ deliverToStaff: jest.fn() }));
jest.mock('../../util/staffRecipients', () => ({ houseOwnerRecipients: jest.fn() }));
jest.mock('../../util/sentry/scheduler', () => ({ onSchedule: () => () => undefined }));
jest.mock('../../config', () => ({ STRIPE_SECRET_KEY: 'STRIPE_SECRET_KEY' }));

import type Stripe from 'stripe';
import { handleRefundFailed, type TellOwners } from '../../webhooks/refundFailure';
import { owedLedgerIn } from '../../webhooks/refundPayback';
import {
  reverseTransferForDispute,
  reverseTransfersForRefunds,
} from '../../webhooks/transferReversals';
import { OVERDUE_DAYS, retryOwedPaybacks } from '../../scheduled/refundPaybackRetry';
import { settleFromOwed } from '../../webhooks/refundPaybackOwed';
import { ctx, fakeDb, fakeStripe, paidAndRestored } from './refundFailureFakes';

const insufficientFunds = () =>
  Object.assign(new Error('insufficient available funds'), {
    type: 'StripeInvalidRequestError',
    statusCode: 400,
    code: 'balance_insufficient',
  });

/** A $1,000 refund that succeeded, was reversed 99250, then failed; Stripe refuses the payback. */
async function failedWithPaybackOwed() {
  const f = fakeStripe();
  const docs: Record<string, Record<string, any>> = {
    ...paidAndRestored(),
    'rentRefunds/pi_1_req-00001': { refundId: 're_1', status: 'refunded', amountCents: 100000 },
  };
  const db = fakeDb(docs);
  f.state.refunds.push({
    id: 're_1',
    amount: 100000,
    status: 'failed',
    created: 1,
    metadata: { paymentId: 'pi_1', refundRequestId: 'req-00001' },
  });
  f.reverse('tr_1', 99250, { reason: 'refund', refundId: 're_1', chargeId: 'ch_1' });
  const create = f.stripe.transfers.create.getMockImplementation()!;
  f.stripe.transfers.create.mockRejectedValue(insufficientFunds());
  const tellOwners = jest.fn<ReturnType<TellOwners>, Parameters<TellOwners>>(async () => ({
    outcome: 'sent' as const,
    sent: 1,
  }));
  await handleRefundFailed({ id: 're_1' }, { stripe: f.stripe, db, ctx, tellOwners });
  const allowPayback = () => f.stripe.transfers.create.mockImplementation(create);
  return { ...f, db, docs, tellOwners, allowPayback };
}

beforeEach(() => jest.clearAllMocks());

describe('a payback Stripe refuses for funds', () => {
  it('leaves it owed and acks; the balance, the record and the push happen at once', async () => {
    const t = await failedWithPaybackOwed();

    expect(t.docs['refundPaybacks/re_1']).toMatchObject({
      status: 'owed',
      amountCents: 99250,
      chargeId: 'ch_1',
      destination: 'acct_house',
      idempotencyKey: 'refund-payback-re_1',
      lastErrorCode: 'balance_insufficient',
    });
    expect(t.docs['guests/g1'].rentOwed).toBe(0);
    expect(t.docs['rentRefunds/pi_1_req-00001'].status).toBe('refund_failed');
    expect(t.tellOwners).toHaveBeenCalledTimes(1);
    expect(t.tellOwners).toHaveBeenCalledWith('house_1', null, {
      amountCents: 100000,
      returnedCents: 99250,
      returnedPaid: false,
      takenBackCents: 100000,
    });
  });

  it('the hourly retry pays it once, under a key past the refused one, and then leaves it alone', async () => {
    const t = await failedWithPaybackOwed();
    t.allowPayback();

    expect(await retryOwedPaybacks(t.stripe, t.db)).toEqual({
      owed: 1,
      paid: 1,
      stillOwed: 0,
      failed: 0,
    });
    expect(await retryOwedPaybacks(t.stripe, t.db)).toEqual({
      owed: 0,
      paid: 0,
      stillOwed: 0,
      failed: 0,
    });

    expect(t.state.created).toEqual([
      expect.objectContaining({
        params: expect.objectContaining({ amount: 99250, destination: 'acct_house' }),
        // The first try was refused outright, so the retry moves to a new key.
        key: 'refund-payback-re_1-99250-1',
      }),
    ]);
    expect(t.docs['refundPaybacks/re_1'].status).toBe('paid');
  });

  it('a payback Stripe made but that was never recorded is found, not made again', async () => {
    const t = await failedWithPaybackOwed();
    t.allowPayback();
    await t.stripe.transfers.create({
      amount: 99250,
      currency: 'usd',
      destination: 'acct_house',
      transfer_group: 'refund-payback-ch_1',
      metadata: { reason: 'refund_failed', refundId: 're_1', chargeId: 'ch_1' },
    });
    t.stripe.transfers.create.mockClear();

    await retryOwedPaybacks(t.stripe, t.db);

    expect(t.stripe.transfers.create).not.toHaveBeenCalled();
    expect(t.docs['refundPaybacks/re_1'].status).toBe('paid');
  });

  it(`still owed after ${OVERDUE_DAYS} days: logged at error once, with ids only`, async () => {
    const t = await failedWithPaybackOwed();
    const later = Date.now() + (OVERDUE_DAYS + 1) * 24 * 60 * 60 * 1000;

    await retryOwedPaybacks(t.stripe, t.db, later);
    await retryOwedPaybacks(t.stripe, t.db, later);

    const overdue = mockLogger.error.mock.calls.filter(([m]) => m === 'refund_payback.overdue');
    expect(overdue).toEqual([
      [
        'refund_payback.overdue',
        { refundId: 're_1', chargeId: 'ch_1', amount: 99250, owedDays: OVERDUE_DAYS + 1 },
      ],
    ]);
  });
});

describe('a later refund or dispute while the payback is owed', () => {
  it('a dispute takes 750 from the transfer and the rest from the owed payback; then 750 is paid', async () => {
    const t = await failedWithPaybackOwed();
    const dispute = { id: 'dp_1', charge: 'ch_1', amount: 100000, status: 'needs_response' };

    await reverseTransferForDispute(
      t.stripe,
      dispute as unknown as Stripe.Dispute,
      ctx,
      owedLedgerIn(t.db),
    );
    await reverseTransferForDispute(
      t.stripe,
      dispute as unknown as Stripe.Dispute,
      ctx,
      owedLedgerIn(t.db),
    );

    expect(
      t.state.reversals.tr_1.filter((r) => r.metadata.disputeId === 'dp_1').map((r) => r.amount),
    ).toEqual([750]);
    expect(t.docs['refundPaybacks/re_1'].offsets).toEqual({ 'dispute:dp_1': 98500 });

    t.allowPayback();
    await retryOwedPaybacks(t.stripe, t.db);
    expect(t.state.created.map((c) => c.params.amount)).toEqual([750]);
  });

  it('a refund made again takes its share the same way, counted once across events', async () => {
    const t = await failedWithPaybackOwed();
    t.state.refunds.push({ id: 're_2', amount: 100000, status: 'succeeded', created: 2 });

    await reverseTransfersForRefunds(t.stripe, 'ch_1', ctx, owedLedgerIn(t.db));
    await reverseTransfersForRefunds(t.stripe, 'ch_1', ctx, owedLedgerIn(t.db));

    expect(
      t.state.reversals.tr_1.filter((r) => r.metadata.refundId === 're_2').map((r) => r.amount),
    ).toEqual([750]);
    expect(t.docs['refundPaybacks/re_1'].offsets).toEqual({ 'refund:re_2': 98500 });
  });

  it('a share is taken from an owed payback once per refund or dispute, however often asked', async () => {
    const t = await failedWithPaybackOwed();
    const tag = { reason: 'dispute' as const, id: 'dp_1', chargeId: 'ch_1' };

    expect(await settleFromOwed(t.db, 're_1', tag, 98500)).toBe(98500);
    expect(await settleFromOwed(t.db, 're_1', tag, 98500)).toBe(98500);
    expect(await settleFromOwed(t.db, 're_1', { ...tag, id: 'dp_2' }, 5000)).toBe(750);

    expect(t.docs['refundPaybacks/re_1'].offsets).toEqual({
      'dispute:dp_1': 98500,
      'dispute:dp_2': 750,
    });
  });
});
