/**
 * checkPaymentRecord: a payment whose refund already failed can't be refunded
 * again in the app. Stripe refuses another refund to the same card or account
 * ("A previous attempt to refund charge … to card … failed", test mode
 * 2026-12-03), so the app refuses up front, preview included, and sends the
 * operator to support, as the owners' failed-refund notice does.
 */
jest.mock('../../util/supportAddress', () => ({ supportAddress: () => 'help@example.com' }));

import { checkPaymentRecord } from '../../refunds/refundChecks';

const PAYMENT = {
  houseId: 'house_1',
  status: 'succeeded',
  stripePaymentIntentId: 'pi_1',
  currency: 'usd',
};

const refusal = (payment: Record<string, unknown>) => {
  try {
    checkPaymentRecord('pi_1', payment);
    return null;
  } catch (err) {
    const e = err as { code?: string; message?: string; details?: unknown };
    return { code: e.code, message: e.message, details: e.details };
  }
};

describe('checkPaymentRecord after a failed refund', () => {
  it('refuses a payment whose refund failed, and names the support address', () => {
    const r = refusal({
      ...PAYMENT,
      refundFailures: { re_1: { refundStatus: 'failed', amountCents: 100000 } },
    });
    expect(r?.code).toBe('failed-precondition');
    expect(r?.message).toBe(
      "This payment's earlier refund didn't reach the resident, and Stripe won't refund it again. " +
        'Refund the resident another way, or contact Regroup support at help@example.com.',
    );
    expect(r?.details).toEqual({ reason: 'refund-failed', supportEmail: 'help@example.com' });
  });

  it('treats a recorded failure with no status as failed', () => {
    expect(refusal({ ...PAYMENT, refundFailures: { re_1: { amountCents: 100000 } } })?.code).toBe(
      'failed-precondition',
    );
  });

  it('allows a payment whose only recorded refund was canceled', () => {
    expect(
      refusal({ ...PAYMENT, refundFailures: { re_1: { refundStatus: 'canceled', amountCents: 100000 } } }),
    ).toBeNull();
  });

  it('allows a payment with no recorded refund failure', () => {
    expect(refusal(PAYMENT)).toBeNull();
    expect(refusal({ ...PAYMENT, refundFailures: {} })).toBeNull();
  });
});
