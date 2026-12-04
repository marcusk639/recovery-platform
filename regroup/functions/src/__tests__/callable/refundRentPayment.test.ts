// refundRentPayment: house money staff refund a rent payment from the app
// (disputes design §3, PR 4). Stripe refunds from the platform balance; the
// charge.refunded webhook reverses the house's share (houseShare.ts), so the
// refund never sets reverse_transfer. Who may, which payments, how much.
jest.mock('firebase-functions/v2/https', () => ({
  onCall: (_optsOrHandler: any, handler?: Function) =>
    typeof _optsOrHandler === 'function' ? _optsOrHandler : handler,
  HttpsError: class extends Error {
    constructor(
      public code: string,
      message: string,
      public details?: unknown,
    ) {
      super(message);
    }
  },
}));
jest.mock('firebase-functions', () => jest.requireActual('./helpers/refundFakes').loggerMock());
jest.mock('firebase-admin', () => jest.requireActual('./helpers/refundFakes').adminMock());
jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { serverTimestamp: () => '__serverTimestamp__' },
}));
jest.mock('../../util/houseRoleStore', () =>
  jest.requireActual('./helpers/refundFakes').roleStoreMock(),
);
jest.mock('../../util/staffDelivery', () =>
  jest.requireActual('./helpers/refundFakes').deliveryMock(),
);
jest.mock('../../util/stripe', () => ({
  ...jest.requireActual('../../util/stripe'),
  createStripeClient: () => jest.requireActual('./helpers/refundFakes').stripe,
}));

import { refundRentPayment } from '../../callable/refundRentPayment';
import { push, resetFakes, store, stripe, stripeState, writes } from './helpers/refundFakes';

const call = (uid: string | null, data: unknown, token: object = {}) =>
  (refundRentPayment as any)({ auth: uid ? { uid, token } : undefined, data });
const refund = (uid: string, extra: object = {}) =>
  call(uid, { paymentId: 'pi_1', amountCents: 100000, requestId: 'req-00001', ...extra });

beforeEach(resetFakes);

const nothingHappened = () => {
  expect(stripe.refunds.create).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
  expect(push.send).not.toHaveBeenCalled();
};

describe('refundRentPayment: who may refund', () => {
  it('refuses a signed-out caller', async () => {
    await expect(call(null, { paymentId: 'pi_1' })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    nothingHappened();
  });

  it('refuses the demo account', async () => {
    await expect(
      call(
        'owner',
        { paymentId: 'pi_1', amountCents: 100, requestId: 'req-00001' },
        { demo: true },
      ),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    nothingHappened();
  });

  it("refuses a peer leader, a resident and another house's owner", async () => {
    for (const uid of ['peer', 'res', 'otherOwner', 'stranger']) {
      await expect(refund(uid)).rejects.toMatchObject({ code: 'permission-denied' });
    }
    expect(stripe.paymentIntents.retrieve).not.toHaveBeenCalled();
    nothingHappened();
  });

  it('answers not-found for an unknown payment, one with no house, or a missing house', async () => {
    store['payments/pi_orphan'] = { status: 'succeeded', stripePaymentIntentId: 'pi_orphan' };
    store['payments/pi_gone'] = { houseId: 'h9', status: 'succeeded' };
    for (const paymentId of ['pi_missing', 'pi_orphan', 'pi_gone']) {
      await expect(refund('owner', { paymentId })).rejects.toMatchObject({ code: 'not-found' });
    }
    nothingHappened();
  });
});

describe('refundRentPayment: the owner refunds', () => {
  it('refunds the charge once, with the request metadata, leaving the reversal to the webhook', async () => {
    await expect(refund('owner')).resolves.toEqual({
      refundId: 're_1',
      refundStatus: 'succeeded',
      amountCents: 100000,
      houseCostCents: 99250,
      replayed: false,
    });
    expect(stripe.refunds.create).toHaveBeenCalledTimes(1);
    const [params, opts] = stripe.refunds.create.mock.calls[0] as unknown as [any, any];
    expect(params).toEqual({
      charge: 'ch_1',
      amount: 100000,
      reason: 'requested_by_customer',
      metadata: {
        houseId: 'h1',
        initiatedByUid: 'owner',
        reason: 'requested_by_customer',
        paymentId: 'pi_1',
        refundRequestId: 'req-00001',
      },
    });
    // One policy for app and Dashboard refunds: transferReversals.ts reverses.
    expect(params).not.toHaveProperty('reverse_transfer');
    expect(params).not.toHaveProperty('refund_application_fee');
    expect(opts).toEqual({ idempotencyKey: 'rent-refund-pi_1-req-00001' });
  });

  it('writes the server-only audit record, before and after Stripe', async () => {
    await refund('owner', { reason: 'duplicate', amountCents: 25000 });
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({
      paymentId: 'pi_1',
      requestId: 'req-00001',
      houseId: 'h1',
      chargeId: 'ch_1',
      amountCents: 25000,
      reason: 'duplicate',
      initiatedByUid: 'owner',
      initiatedByTier: 'owner',
      status: 'refunded',
      refundId: 're_1',
      refundStatus: 'succeeded',
      houseCostCents: 24813,
      ownerNoticeOwed: false,
    });
    expect(writes.map((w) => w.op)).toEqual(['create', 'set']);
    expect((stripe.refunds.create.mock.calls[0] as any)[0].reason).toBe('duplicate');
  });

  it("tells nobody about the owner's own refund", async () => {
    await refund('owner');
    expect(push.send).not.toHaveBeenCalled();
  });

  it("passes no Stripe reason for 'other'", async () => {
    await refund('owner', { reason: 'other', amountCents: 100 });
    expect((stripe.refunds.create.mock.calls[0] as any)[0]).not.toHaveProperty('reason');
  });
});

describe('refundRentPayment: a manager refunds', () => {
  it("refunds and pushes the owners, by the staff member's name, amounts only", async () => {
    await expect(refund('mgr', { amountCents: 50000 })).resolves.toMatchObject({
      refundId: 're_1',
      houseCostCents: 49625,
    });
    expect(push.send).toHaveBeenCalledTimes(1);
    const [houseId, uids, title, body, screen] = push.send.mock.calls[0];
    expect(houseId).toBe('h1');
    expect(uids).toEqual(['owner']);
    expect(title).toBe('Rent refunded');
    expect(body).toBe(
      'Morgan Lee refunded $500.00 of the Nov 3 payment. $496.25 comes out of your balance: ' +
        "the refund, less Regroup's fee, plus Stripe's processing cost, which Stripe doesn't return.",
    );
    expect(screen).toBe('paymentDashboard');
    // The resident is never on the lock screen.
    expect(`${title} ${body}`).not.toMatch(/Rita|Resident|rita@/);
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({
      initiatedByTier: 'manager',
      ownerNoticeOwed: true,
      ownerNoticeSent: true,
      ownerNoticeOutcome: 'sent',
    });
  });

  it('tells the owners of a charge with no recorded margin what the older rule takes', async () => {
    stripeState.margin = undefined;
    await expect(refund('mgr')).resolves.toMatchObject({ houseCostCents: 96320 });
    expect(push.send.mock.calls[0][3]).toBe(
      'Morgan Lee refunded $1000.00 of the Nov 3 payment. $963.20 comes out of your balance: the refund, less the fee on it.',
    );
  });

  it('still tells the owners about a pending refund (an ACH refund settles later)', async () => {
    stripe.refunds.create.mockResolvedValueOnce({
      id: 're_pending',
      amount: 100000,
      status: 'pending',
      metadata: {},
    });
    await expect(refund('mgr')).resolves.toMatchObject({ refundStatus: 'pending' });
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({ status: 'refunded' });
    expect(push.send).toHaveBeenCalledTimes(1);
  });

  it('keeps the refund when the push fails, and records the notice as still owed', async () => {
    push.send.mockResolvedValue({ outcome: 'failed', failed: 1 });
    await expect(refund('mgr')).resolves.toMatchObject({ refundId: 're_1' });
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({
      status: 'refunded',
      ownerNoticeSent: false,
      ownerNoticeOutcome: 'failed',
    });
  });

  it('keeps the refund when the push throws', async () => {
    push.send.mockRejectedValue(new Error('users unreadable'));
    await expect(refund('mgr')).resolves.toMatchObject({ refundId: 're_1' });
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({ status: 'refunded' });
    expect(store['rentRefunds/pi_1_req-00001'].ownerNoticeSent).toBeUndefined();
  });
});
