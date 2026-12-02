// S4: the client secret of a replacement's first payment when, and only when,
// the bank asks the operator to authenticate it (PaymentIntent requires_action).
// Best effort: it runs after the replacement is recorded, so it never throws.

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

const mockStripeConstructor = jest.fn();
jest.mock('stripe', () =>
  jest.fn().mockImplementation((...args: unknown[]) => {
    mockStripeConstructor(...args);
    return {
      subscriptions: { retrieve: (...a: unknown[]) => mockRetrieveSubscription(...a) },
      paymentIntents: { retrieve: (...a: unknown[]) => mockRetrievePaymentIntent(...a) },
    };
  }),
);

import { logger } from 'firebase-functions';
import { pendingPaymentAction, type PaymentActionClient } from '../../api/paymentAction';

const mockRetrieveSubscription = jest.fn();
const mockRetrievePaymentIntent = jest.fn();
const client = {
  subscriptions: { retrieve: (...a: unknown[]) => mockRetrieveSubscription(...a) },
  paymentIntents: { retrieve: (...a: unknown[]) => mockRetrievePaymentIntent(...a) },
} as unknown as PaymentActionClient;

const subscriptionWithPayment = (payment: object | null) => ({
  id: 'sub_1',
  status: 'incomplete',
  latest_invoice: {
    id: 'in_1',
    payments: { data: payment ? [{ payment }] : [] },
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockRetrieveSubscription.mockResolvedValue(
    subscriptionWithPayment({ type: 'payment_intent', payment_intent: 'pi_1' }),
  );
  mockRetrievePaymentIntent.mockResolvedValue({
    id: 'pi_1',
    status: 'requires_action',
    client_secret: 'pi_1_secret_x',
  });
});

describe('pendingPaymentAction', () => {
  it("returns the first payment's client secret when it requires action", async () => {
    await expect(pendingPaymentAction('sub_1', client)).resolves.toEqual({
      clientSecret: 'pi_1_secret_x',
    });
    expect(mockRetrieveSubscription).toHaveBeenCalledWith('sub_1', {
      expand: ['latest_invoice.payments'],
    });
    expect(mockRetrievePaymentIntent).toHaveBeenCalledWith('pi_1');
  });

  it('accepts an expanded PaymentIntent on the invoice payment', async () => {
    mockRetrieveSubscription.mockResolvedValue(
      subscriptionWithPayment({ type: 'payment_intent', payment_intent: { id: 'pi_1' } }),
    );
    await expect(pendingPaymentAction('sub_1', client)).resolves.toEqual({
      clientSecret: 'pi_1_secret_x',
    });
  });

  it.each(['requires_payment_method', 'succeeded', 'processing', 'canceled'])(
    'returns null for a payment that is %s: nothing to authenticate',
    async (status) => {
      mockRetrievePaymentIntent.mockResolvedValue({ id: 'pi_1', status, client_secret: 'x' });
      await expect(pendingPaymentAction('sub_1', client)).resolves.toBeNull();
    },
  );

  it('finds the attempt waiting for the bank when an earlier one is listed too (review L3)', async () => {
    mockRetrieveSubscription.mockResolvedValue({
      id: 'sub_1',
      latest_invoice: {
        id: 'in_1',
        payments: {
          data: [
            { payment: { type: 'payment_intent', payment_intent: 'pi_old' } },
            { payment: { type: 'payment_intent', payment_intent: 'pi_1' } },
          ],
        },
      },
    });
    mockRetrievePaymentIntent.mockImplementation(async (id: string) =>
      id === 'pi_old'
        ? { id, status: 'canceled', client_secret: 'pi_old_secret' }
        : { id, status: 'requires_action', client_secret: 'pi_1_secret_x' },
    );
    await expect(pendingPaymentAction('sub_1', client)).resolves.toEqual({
      clientSecret: 'pi_1_secret_x',
    });
  });

  it('returns null for an invoice with no PaymentIntent payment', async () => {
    mockRetrieveSubscription.mockResolvedValue(subscriptionWithPayment(null));
    await expect(pendingPaymentAction('sub_1', client)).resolves.toBeNull();
    expect(mockRetrievePaymentIntent).not.toHaveBeenCalled();
  });

  it('returns null for a subscription with no invoice object', async () => {
    mockRetrieveSubscription.mockResolvedValue({ id: 'sub_1', latest_invoice: 'in_1' });
    await expect(pendingPaymentAction('sub_1', client)).resolves.toBeNull();
  });

  it('never throws: a Stripe failure is logged by id and gives null', async () => {
    mockRetrieveSubscription.mockRejectedValue(
      Object.assign(new Error('op@example.com: api down'), { type: 'StripeAPIError' }),
    );
    await expect(pendingPaymentAction('sub_1', client)).resolves.toBeNull();
    // Error level: the operator lost the step and must find Manage Billing.
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls);
    expect(logged).toContain('sub_1');
    expect(logged).toContain('StripeAPIError');
    expect(logged).toContain('[email]: api down');
    expect(logged).not.toContain('op@example.com');
  });

  it('never logs the client secret', async () => {
    await pendingPaymentAction('sub_1', client);
    const logged = JSON.stringify([
      (logger.info as jest.Mock).mock.calls,
      (logger.warn as jest.Mock).mock.calls,
    ]);
    expect(logged).not.toContain('pi_1_secret_x');
  });

  it('S4 review: without a client it builds a short one with no retries, so the callable keeps its 60 s', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    await expect(pendingPaymentAction('sub_1')).resolves.toEqual({ clientSecret: 'pi_1_secret_x' });
    expect(mockStripeConstructor).toHaveBeenCalledWith(
      'sk_test_x',
      expect.objectContaining({ timeout: 8000, maxNetworkRetries: 0 }),
    );
  });
});
