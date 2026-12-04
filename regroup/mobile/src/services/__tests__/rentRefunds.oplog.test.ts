/**
 * The app's side of rent refunds (refundRentPayment callable): which payments
 * offer Refund, what is sent for a preview and a refund, and what the user is
 * told when the server refuses. The server decides again on every call.
 */
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-firebase/auth', () => require('../../../__mocks__/firebase-modular/auth'));

import { getOpLog, resetOpLog, seedCall } from '../../../__mocks__/firebase-modular/log';
import {
  canRefundPayment,
  isDefinitiveRefusal,
  refundRequestIdFor,
  settleRefundRequest,
  newRefundRequestId,
  previewRentRefund,
  refundErrorMessage,
  refundRentPayment,
  REFUND_FAILED_MESSAGE,
} from '../rentRefunds';

beforeEach(resetOpLog);

const paid = {
  id: 'pi_1',
  status: 'succeeded' as const,
  stripePaymentIntentId: 'pi_1',
  amount: 100000,
};

describe('canRefundPayment', () => {
  it('offers Refund for an app payment that went through and has money left to refund', () => {
    expect(canRefundPayment(paid)).toBe(true);
    expect(canRefundPayment({ ...paid, refundedAmountCents: 40000 })).toBe(true);
  });

  it('not for a manual payment, a failed or pending one, a disputed one, or one refunded in full', () => {
    expect(canRefundPayment({ ...paid, id: 'manual1', stripePaymentIntentId: undefined })).toBe(
      false,
    );
    expect(canRefundPayment({ ...paid, status: 'failed' })).toBe(false);
    expect(canRefundPayment({ ...paid, status: 'pending' })).toBe(false);
    expect(canRefundPayment({ ...paid, status: 'resolved_offline' })).toBe(false);
    expect(canRefundPayment({ ...paid, disputed: true })).toBe(false);
    expect(canRefundPayment({ ...paid, refundedAmountCents: 100000 })).toBe(false);
  });
});

describe('the callable', () => {
  it('asks for a preview with or without an amount', async () => {
    seedCall('refundRentPayment', {
      refundableCents: 100000,
      amountCents: 100000,
      houseCostCents: 99250,
    });
    await expect(previewRentRefund('pi_1')).resolves.toMatchObject({ houseCostCents: 99250 });
    await previewRentRefund('pi_1', 5000);
    expect(getOpLog()).toEqual([
      { op: 'call', path: 'refundRentPayment', data: { paymentId: 'pi_1', preview: true } },
      {
        op: 'call',
        path: 'refundRentPayment',
        data: { paymentId: 'pi_1', preview: true, amountCents: 5000 },
      },
    ]);
  });

  it('sends the refund with its request id, and writes nothing itself', async () => {
    seedCall('refundRentPayment', { refundId: 're_1', amountCents: 5000, houseCostCents: 4963 });
    await refundRentPayment({
      paymentId: 'pi_1',
      amountCents: 5000,
      requestId: 'abcdefghijklmnopqrst',
      reason: 'requested_by_customer',
    });
    expect(getOpLog()).toEqual([
      {
        op: 'call',
        path: 'refundRentPayment',
        data: {
          paymentId: 'pi_1',
          amountCents: 5000,
          requestId: 'abcdefghijklmnopqrst',
          reason: 'requested_by_customer',
        },
      },
    ]);
  });

  // A Firestore auto-id (20 letters and digits on the device; the mock's are
  // shorter), so it fits the server's [A-Za-z0-9_-]{8,64}. Nothing is written.
  it('makes a fresh request id each time, without touching Firestore', () => {
    const a = newRefundRequestId();
    const b = newRefundRequestId();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(getOpLog().filter((e: { op: string }) => e.op !== 'doc')).toEqual([]);
  });
});

describe('refundErrorMessage', () => {
  it("shows the server's own words for its refusals", () => {
    expect(
      refundErrorMessage({
        code: 'out-of-range',
        message: 'At most $600.00 of this payment can be refunded.',
      }),
    ).toBe('At most $600.00 of this payment can be refunded.');
    expect(
      refundErrorMessage({
        code: 'functions/failed-precondition',
        message: '[functions/failed-precondition] This payment has already been refunded in full.',
      }),
    ).toBe('This payment has already been refunded in full.');
  });

  it('sends the operator to support, at the address the server names, for a disputed payment', () => {
    const disputed = (details: unknown) =>
      refundErrorMessage({ code: 'functions/failed-precondition', message: 'whatever', details });
    expect(disputed({ reason: 'disputed', supportEmail: 'help@example.org' })).toBe(
      "This payment is disputed with the resident's bank, so it can't be refunded here. Contact Regroup support at help@example.org.",
    );
    // No usable address from the server: the published one.
    for (const supportEmail of [undefined, '', 'not an email', 42]) {
      expect(disputed({ reason: 'disputed', supportEmail })).toBe(
        "This payment is disputed with the resident's bank, so it can't be refunded here. Contact Regroup support at admin@regroup-app.com.",
      );
    }
  });

  it('a generic message for anything else', () => {
    expect(refundErrorMessage({ code: 'internal', message: 'INTERNAL' })).toBe(
      REFUND_FAILED_MESSAGE,
    );
    expect(refundErrorMessage(new Error('Network request failed'))).toBe(REFUND_FAILED_MESSAGE);
    expect(refundErrorMessage(undefined)).toBe(REFUND_FAILED_MESSAGE);
  });
});

describe('request ids across attempts', () => {
  it('keeps one id per payment and amount until settled, then makes a new one', () => {
    const first = refundRequestIdFor('pi_1', 500);
    expect(refundRequestIdFor('pi_1', 500)).toBe(first);
    expect(refundRequestIdFor('pi_1', 600)).not.toBe(first);
    expect(refundRequestIdFor('pi_2', 500)).not.toBe(first);
    settleRefundRequest('pi_1', 500);
    expect(refundRequestIdFor('pi_1', 500)).not.toBe(first);
  });

  it('counts only a refusal as settled, never a timeout or network error', () => {
    expect(isDefinitiveRefusal({ code: 'failed-precondition' })).toBe(true);
    expect(isDefinitiveRefusal({ code: 'functions/out-of-range' })).toBe(true);
    expect(isDefinitiveRefusal({ code: 'unavailable' })).toBe(false);
    expect(isDefinitiveRefusal({ code: 'deadline-exceeded' })).toBe(false);
    expect(isDefinitiveRefusal({ code: 'internal' })).toBe(false);
    expect(isDefinitiveRefusal(new Error('Network request failed'))).toBe(false);
  });
});
