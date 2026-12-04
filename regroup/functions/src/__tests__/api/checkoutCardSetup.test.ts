// S4 (3-D Secure at checkout): the second checkout call subscribes the customer
// whose SetupIntent the browser authenticated. This module decides whether the
// SetupIntent the client names may be used: it must be this operator's checkout
// SetupIntent, authenticated, recent, and the customer's default card.

class HttpsError extends Error {
  code: string;
  details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
}
jest.mock('firebase-functions/v2/https', () => ({ HttpsError }));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

import { logger } from 'firebase-functions';
import {
  authenticatedCheckoutCustomer,
  CARD_NOT_CONFIRMED_MESSAGE,
  CARD_SETUP_UNUSABLE_MESSAGE,
  SETUP_AUTHENTICATION_WINDOW_MS,
  type CheckoutSetupClient,
} from '../../api/checkoutCardSetup';
import { CHECKOUT_SETUP_PURPOSE } from '../../api/cardValidation';

const NOW = 1_800_000_000_000;
const mockRetrieveSetupIntent = jest.fn();
const mockRetrieveCustomer = jest.fn();
const mockDeleteCustomer = jest.fn();
const mockListSubscriptions = jest.fn();
const client = {
  setupIntents: { retrieve: (...a: unknown[]) => mockRetrieveSetupIntent(...a) },
  subscriptions: { list: (...a: unknown[]) => mockListSubscriptions(...a) },
  customers: {
    retrieve: (...a: unknown[]) => mockRetrieveCustomer(...a),
    del: (...a: unknown[]) => mockDeleteCustomer(...a),
  },
} as unknown as CheckoutSetupClient;

const setupIntent = (overrides: object = {}) => ({
  id: 'seti_1',
  status: 'succeeded',
  customer: 'cus_1',
  payment_method: 'pm_1',
  created: Math.floor(NOW / 1000) - 60,
  metadata: { userId: 'user-1', purpose: CHECKOUT_SETUP_PURPOSE },
  ...overrides,
});
const use = () => authenticatedCheckoutCustomer(client, 'seti_1', 'user-1', NOW);

beforeEach(() => {
  jest.clearAllMocks();
  mockRetrieveSetupIntent.mockResolvedValue(setupIntent());
  mockRetrieveCustomer.mockResolvedValue({
    id: 'cus_1',
    invoice_settings: { default_payment_method: 'pm_1' },
  });
  mockDeleteCustomer.mockResolvedValue({ id: 'cus_1', deleted: true });
  mockListSubscriptions.mockResolvedValue({ data: [] });
});

describe('authenticatedCheckoutCustomer', () => {
  it("returns the authenticated SetupIntent's customer", async () => {
    await expect(use()).resolves.toBe('cus_1');
    expect(mockRetrieveSetupIntent).toHaveBeenCalledWith('seti_1');
    expect(mockRetrieveCustomer).toHaveBeenCalledWith('cus_1');
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });

  it('S4 review M2: refuses a customer already billed by a live subscription the record does not show', async () => {
    // A second call whose subscription create timed out, retried after the
    // lock expired: the email lookup can miss this customer, so it is checked here.
    mockListSubscriptions.mockResolvedValue({ data: [{ id: 'sub_1', status: 'trialing' }] });
    await expect(use()).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'unrecorded-subscription' },
    });
    expect(mockListSubscriptions).toHaveBeenCalledWith({ customer: 'cus_1', status: 'all', limit: 20 });
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });

  it('refuses a customer that already had a subscription, even an ended one', async () => {
    mockListSubscriptions.mockResolvedValue({ data: [{ id: 'sub_1', status: 'canceled' }] });
    await expect(use()).rejects.toMatchObject({ message: CARD_SETUP_UNUSABLE_MESSAGE });
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });

  it('accepts expanded customer and payment method objects', async () => {
    mockRetrieveSetupIntent.mockResolvedValue(
      setupIntent({ customer: { id: 'cus_1' }, payment_method: { id: 'pm_1' } }),
    );
    mockRetrieveCustomer.mockResolvedValue({
      id: 'cus_1',
      invoice_settings: { default_payment_method: { id: 'pm_1' } },
    });
    await expect(use()).resolves.toBe('cus_1');
  });

  it.each([
    ['another operator', { metadata: { userId: 'user-2', purpose: CHECKOUT_SETUP_PURPOSE } }],
    ['no purpose tag', { metadata: { userId: 'user-1' } }],
    ['no metadata', { metadata: {} }],
    ['no customer', { customer: null }],
  ])("refuses a SetupIntent that isn't this operator's checkout one (%s) and deletes nothing", async (_label, overrides) => {
    mockRetrieveSetupIntent.mockResolvedValue(setupIntent(overrides));
    await expect(use()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: CARD_SETUP_UNUSABLE_MESSAGE,
    });
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
    expect(mockRetrieveCustomer).not.toHaveBeenCalled();
  });

  it.each(['requires_action', 'requires_payment_method', 'canceled'])(
    "S4 review: another operator's unconfirmed SetupIntent (%s) is refused as unusable, its customer untouched",
    async (status) => {
      // Ownership is checked before status: otherwise naming someone else's
      // pending SetupIntent would delete their customer.
      mockRetrieveSetupIntent.mockResolvedValue(
        setupIntent({ status, metadata: { userId: 'user-2', purpose: CHECKOUT_SETUP_PURPOSE } }),
      );
      await expect(use()).rejects.toMatchObject({
        code: 'failed-precondition',
        message: CARD_SETUP_UNUSABLE_MESSAGE,
      });
      expect(mockDeleteCustomer).not.toHaveBeenCalled();
      expect(mockRetrieveCustomer).not.toHaveBeenCalled();
    },
  );

  it('refuses a SetupIntent Stripe does not have', async () => {
    mockRetrieveSetupIntent.mockRejectedValue(
      Object.assign(new Error('No such setupintent'), {
        type: 'StripeInvalidRequestError',
        statusCode: 404,
        code: 'resource_missing',
      }),
    );
    await expect(use()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: CARD_SETUP_UNUSABLE_MESSAGE,
    });
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });

  it('rethrows any other retrieve failure as it is', async () => {
    const outage = Object.assign(new Error('api down'), { type: 'StripeAPIError', statusCode: 500 });
    mockRetrieveSetupIntent.mockRejectedValue(outage);
    await expect(use()).rejects.toBe(outage);
  });

  it.each(['requires_action', 'requires_payment_method', 'canceled', 'processing'])(
    "refuses an unconfirmed SetupIntent (%s) and deletes its customer, which never had a subscription",
    async (status) => {
      mockRetrieveSetupIntent.mockResolvedValue(setupIntent({ status }));
      await expect(use()).rejects.toMatchObject({
        code: 'failed-precondition',
        message: CARD_NOT_CONFIRMED_MESSAGE,
      });
      expect(mockDeleteCustomer).toHaveBeenCalledWith('cus_1');
    },
  );

  it('still refuses when deleting the unconfirmed customer fails, and logs ids only', async () => {
    mockRetrieveSetupIntent.mockResolvedValue(setupIntent({ status: 'requires_payment_method' }));
    mockDeleteCustomer.mockRejectedValue(new Error('jane@example.com is gone'));
    await expect(use()).rejects.toMatchObject({ message: CARD_NOT_CONFIRMED_MESSAGE });
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls);
    expect(logged).toContain('cus_1');
    expect(logged).not.toContain('jane@example.com');
  });

  it('refuses a SetupIntent older than the authentication window, keeping its customer', async () => {
    mockRetrieveSetupIntent.mockResolvedValue(
      setupIntent({ created: Math.floor((NOW - SETUP_AUTHENTICATION_WINDOW_MS) / 1000) - 1 }),
    );
    await expect(use()).rejects.toMatchObject({ message: CARD_SETUP_UNUSABLE_MESSAGE });
    // An old one may be a customer an earlier checkout subscribed.
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });

  it("refuses when the authenticated card isn't the customer's default, which is what Stripe bills", async () => {
    // The browser holds the client secret, so it could confirm the SetupIntent
    // with another card than the one the customer bills by default.
    mockRetrieveSetupIntent.mockResolvedValue(setupIntent({ payment_method: 'pm_other' }));
    await expect(use()).rejects.toMatchObject({ message: CARD_SETUP_UNUSABLE_MESSAGE });
    expect(mockDeleteCustomer).not.toHaveBeenCalled();
  });

  it('refuses a deleted customer', async () => {
    mockRetrieveCustomer.mockResolvedValue({ id: 'cus_1', deleted: true });
    await expect(use()).rejects.toMatchObject({ message: CARD_SETUP_UNUSABLE_MESSAGE });
  });

  it('logs no client secret', async () => {
    mockRetrieveSetupIntent.mockResolvedValue(
      setupIntent({ status: 'requires_action', client_secret: 'seti_1_secret_xyz' }),
    );
    await use().catch(() => undefined);
    const logged = JSON.stringify([
      (logger.warn as jest.Mock).mock.calls,
      (logger.error as jest.Mock).mock.calls,
      (logger.info as jest.Mock).mock.calls,
    ]);
    expect(logged).not.toContain('secret');
  });
});
