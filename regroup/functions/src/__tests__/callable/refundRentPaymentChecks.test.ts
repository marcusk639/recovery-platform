// refundRentPayment: which payments can be refunded and how much, the preview
// the app shows before the confirm step, idempotent replay, Stripe failures,
// and the logs (ids and amounts only). Fakes: helpers/refundFakes.ts.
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
import { logs, push, RENT, resetFakes, store, stripe, stripeState, writes } from './helpers/refundFakes';

const call = (uid: string, data: object) =>
  (refundRentPayment as any)({ auth: { uid, token: {} }, data });
const refund = (uid: string, extra: object = {}) =>
  call(uid, { paymentId: 'pi_1', amountCents: 100000, requestId: 'req-00001', ...extra });
const refused = async (code: string, extra: object = {}) => {
  await expect(refund('owner', extra)).rejects.toMatchObject({ code });
  expect(stripe.refunds.create).not.toHaveBeenCalled();
  expect(writes).toEqual([]);
};

beforeEach(resetFakes);

describe('which payments', () => {
  it('refuses a manual payment (no PaymentIntent) and one that did not succeed', async () => {
    store['payments/pi_1'] = { ...store['payments/pi_1'], stripePaymentIntentId: undefined };
    await refused('failed-precondition');
    store['payments/pi_1'] = {
      ...store['payments/pi_1'],
      stripePaymentIntentId: 'pi_1',
      status: 'failed',
    };
    await refused('failed-precondition');
  });

  it('refuses a disputed payment, by our record or by Stripe, and sends the operator to support', async () => {
    // Owner decision: a disputed payment is support's to settle, never a refund.
    const toSupport = {
      code: 'failed-precondition',
      message: expect.stringContaining('Contact Regroup support at admin@regroup-app.com'),
      details: { reason: 'disputed', supportEmail: 'admin@regroup-app.com' },
    };
    store['payments/pi_1'] = { ...store['payments/pi_1'], disputed: true };
    await expect(refund('owner')).rejects.toMatchObject(toSupport);
    store['payments/pi_1'] = { ...store['payments/pi_1'], disputed: false };
    stripeState.disputed = true;
    await expect(refund('owner')).rejects.toMatchObject(toSupport);
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
  });

  it('names the configured support address (SUPPORT_EMAIL) on a disputed payment', async () => {
    process.env.SUPPORT_EMAIL = 'help@example.org';
    try {
      stripeState.disputed = true;
      await expect(refund('owner')).rejects.toMatchObject({
        message: expect.stringContaining('help@example.org'),
        details: { reason: 'disputed', supportEmail: 'help@example.org' },
      });
    } finally {
      delete process.env.SUPPORT_EMAIL;
    }
  });

  it("refuses a charge that no longer transfers to the house's account", async () => {
    stripeState.destination = 'acct_old';
    await refused('failed-precondition');
    stripeState.destination = null;
    await refused('failed-precondition');
    stripeState.destination = 'acct_house1';
    store['houses/h1'] = { ...store['houses/h1'], stripeAccountId: '' };
    await refused('failed-precondition');
  });

  it("refuses an intent Stripe says belongs to another house, or a charge that didn't succeed", async () => {
    stripeState.intentHouseId = 'h2';
    await refused('failed-precondition');
    stripeState.intentHouseId = 'h1';
    stripeState.chargeStatus = 'pending';
    await refused('failed-precondition');
  });
});

describe('how much', () => {
  it('refuses a missing, zero, negative, fractional or absurd amount, and a bad request id', async () => {
    for (const extra of [
      { amountCents: undefined },
      { amountCents: 0 },
      { amountCents: -100 },
      { amountCents: 100.5 },
      { amountCents: '100' },
      { amountCents: 1e12 },
      { requestId: undefined },
      { requestId: 'short' },
      { requestId: 'has spaces in it' },
      { reason: 'because' },
    ]) {
      await refused('invalid-argument', extra);
    }
  });

  it('refuses more than is left to refund, saying how much is', async () => {
    stripeState.refunds = [{ id: 're_old', amount: 40000, status: 'succeeded', metadata: {} }];
    await expect(refund('owner', { amountCents: 60001 })).rejects.toMatchObject({
      code: 'out-of-range',
      message: 'At most $600.00 of this payment can be refunded.',
      details: { refundableCents: 60000 },
    });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    await expect(refund('owner', { amountCents: 60000 })).resolves.toMatchObject({
      amountCents: 60000,
      // The webhook's running total: share of 100000 less share of the earlier 40000.
      houseCostCents: 99250 - 39700,
    });
  });

  it('refuses a payment already refunded in full', async () => {
    stripeState.refunds = [{ id: 're_old', amount: 100000, status: 'succeeded', metadata: {} }];
    await refused('failed-precondition', { amountCents: 1 });
  });
});

describe('preview', () => {
  it('reports what can be refunded and what it costs the house, refunding nothing', async () => {
    stripeState.refunds = [{ id: 're_old', amount: 20000, status: 'succeeded', metadata: {} }];
    await expect(call('mgr', { paymentId: 'pi_1', preview: true })).resolves.toEqual({
      preview: true,
      refundableCents: 80000,
      amountCents: 80000,
      houseCostCents: 99250 - 19850,
    });
    await expect(
      call('mgr', { paymentId: 'pi_1', preview: true, amountCents: 1000 }),
    ).resolves.toMatchObject({ amountCents: 1000, houseCostCents: 993 });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(writes).toEqual([]);
    expect(push.send).not.toHaveBeenCalled();
  });

  it('caps the cost at what is left on the transfer', async () => {
    stripe.transfers.retrieve.mockResolvedValueOnce({
      id: 'tr_1',
      amount: 100000,
      amount_reversed: 99000,
    });
    await expect(call('owner', { paymentId: 'pi_1', preview: true })).resolves.toMatchObject({
      houseCostCents: 1000,
    });
  });

  it('after a failed refund was paid back, prices the whole share (the payback holds the rest)', async () => {
    // The failed refund's 99250 reversal stays on the transfer; refund.failed
    // paid it back as a new transfer, which the webhook reverses from too.
    stripeState.refunds = [{ id: 're_failed', amount: RENT, status: 'failed', metadata: {} }];
    stripeState.reversals = [{ amount: 99250, metadata: { refundId: 're_failed' } }];
    stripeState.paybacks = [{ id: 'tr_pb', amount: 99250, amount_reversed: 0 }];
    await expect(call('owner', { paymentId: 'pi_1', preview: true })).resolves.toMatchObject({
      refundableCents: RENT,
      houseCostCents: 99250,
    });
  });

  it('after a failed refund whose payback is still owed, prices the whole share too', async () => {
    // refund.failed recorded the payback as owed (Stripe refused it for funds);
    // the webhook takes what the transfer no longer holds from it instead.
    stripeState.refunds = [{ id: 're_failed', amount: RENT, status: 'failed', metadata: {} }];
    stripeState.reversals = [{ amount: 99250, metadata: { refundId: 're_failed' } }];
    store['refundPaybacks/re_failed'] = {
      refundId: 're_failed',
      chargeId: 'ch_1',
      status: 'owed',
      amountCents: 99250,
      offsets: {},
      idempotencyKey: 'refund-payback-re_failed',
    };
    await expect(call('owner', { paymentId: 'pi_1', preview: true })).resolves.toMatchObject({
      houseCostCents: 99250,
    });
  });

  it('is refused to a peer leader like the refund', async () => {
    await expect(call('peer', { paymentId: 'pi_1', preview: true })).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});

describe('idempotent replay', () => {
  it('returns the recorded refund for a repeated request, refunding and telling once', async () => {
    const first = await refund('mgr');
    const again = await refund('mgr');
    expect(again).toEqual({ ...first, replayed: true });
    expect(stripe.refunds.create).toHaveBeenCalledTimes(1);
    expect(push.send).toHaveBeenCalledTimes(1);
  });

  it('replays even once the payment is fully refunded (the record answers first)', async () => {
    await refund('owner');
    stripeState.disputed = true;
    await expect(refund('owner')).resolves.toMatchObject({ refundId: 're_1', replayed: true });
  });

  it("retries an owner's notice that failed, on the repeated request", async () => {
    push.send.mockResolvedValueOnce({ outcome: 'failed', failed: 1 });
    await refund('mgr');
    await refund('mgr');
    expect(push.send).toHaveBeenCalledTimes(2);
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({ ownerNoticeSent: true });
    await refund('mgr');
    expect(push.send).toHaveBeenCalledTimes(2);
  });

  it('adopts the Stripe refund a crashed attempt made, instead of refunding again', async () => {
    store['rentRefunds/pi_1_req-00001'] = {
      paymentId: 'pi_1',
      requestId: 'req-00001',
      houseId: 'h1',
      amountCents: 100000,
      status: 'pending',
    };
    stripeState.refunds = [
      {
        id: 're_crashed',
        amount: 100000,
        status: 'succeeded',
        metadata: { refundRequestId: 'req-00001' },
      },
    ];
    // The webhook has long since reversed it; the cost still counts that reversal in.
    stripeState.reversals = [{ amount: 99250, metadata: { refundId: 're_crashed' } }];
    await expect(refund('owner')).resolves.toMatchObject({
      refundId: 're_crashed',
      replayed: false,
      houseCostCents: 99250,
    });
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({
      status: 'refunded',
      refundId: 're_crashed',
      houseCostCents: 99250,
    });
  });

  it('records the cost read before the refund, even when the webhook reverses it first', async () => {
    stripeState.webhookWinsRace = true;
    await expect(refund('owner')).resolves.toMatchObject({ houseCostCents: 99250 });
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({ houseCostCents: 99250 });
  });

  it("records a refund Stripe failed at once as not made, and doesn't tell the owners it was", async () => {
    stripe.refunds.create.mockResolvedValueOnce({
      id: 're_failed',
      amount: 100000,
      status: 'failed',
      metadata: {},
    });
    await expect(refund('mgr')).resolves.toMatchObject({ refundStatus: 'failed' });
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({ status: 'refund_failed' });
    expect(push.send).not.toHaveBeenCalled();
    await refund('mgr');
    expect(push.send).not.toHaveBeenCalled();
  });

  it('refuses a request id reused for a different amount', async () => {
    await refund('owner', { amountCents: 100 });
    await expect(refund('owner', { amountCents: 200 })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(stripe.refunds.create).toHaveBeenCalledTimes(1);
  });
});

describe('Stripe failures', () => {
  it('a Stripe refusal is failed-precondition with our own words; the request stays retryable', async () => {
    stripeState.createError = Object.assign(new Error('Charge ch_1 for rita@example.com ...'), {
      type: 'StripeInvalidRequestError',
      statusCode: 400,
      code: 'charge_already_refunded',
      requestId: 'req_stripe_1',
    });
    const err = await refund('owner').catch((e: Error) => e);
    expect(err).toMatchObject({ code: 'failed-precondition' });
    expect((err as Error).message).not.toMatch(/ch_1|rita/);
    expect(store['rentRefunds/pi_1_req-00001']).toMatchObject({ status: 'pending' });
    stripeState.createError = null;
    await expect(refund('owner')).resolves.toMatchObject({ refundId: 're_1' });
  });

  it('a failed Stripe read is answered in our words, its message never logged', async () => {
    stripe.paymentIntents.retrieve.mockRejectedValueOnce(
      Object.assign(new Error('No such payment_intent for rita@example.com'), {
        type: 'StripeInvalidRequestError',
        statusCode: 404,
        code: 'resource_missing',
      }),
    );
    const err = await refund('owner').catch((e: Error) => e);
    expect(err).toMatchObject({ code: 'failed-precondition' });
    expect(JSON.stringify(logs)).not.toMatch(/rita|No such/);
    expect(writes).toEqual([]);
  });

  it('a connection error is unavailable', async () => {
    stripeState.createError = Object.assign(new Error('socket hang up'), {
      type: 'StripeConnectionError',
    });
    await expect(refund('owner')).rejects.toMatchObject({ code: 'unavailable' });
  });
});

describe('logs', () => {
  it('carry ids and amounts only: no resident or staff names, emails or Stripe messages', async () => {
    await refund('mgr');
    stripeState.createError = Object.assign(new Error('for rita@example.com'), {
      type: 'StripeInvalidRequestError',
      statusCode: 400,
    });
    await refund('mgr', { requestId: 'req-00002', amountCents: 1 }).catch(() => undefined);
    const text = JSON.stringify(logs);
    expect(logs.length).toBeGreaterThan(0);
    expect(text).not.toMatch(/Rita|Resident|rita@|Morgan|Lee/);
    expect(text).toContain('pi_1');
  });
});
