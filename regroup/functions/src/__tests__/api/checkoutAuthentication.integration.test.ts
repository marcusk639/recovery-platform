// src/__tests__/api/checkoutAuthentication.integration.test.ts
//
// Spec item 9 — SetupIntent card validation at signup.
//
// S4 (3-D Secure at checkout): initializeTierCustomer's two calls, against a
// mocked Stripe. The first hands the browser the step and creates no
// subscription; the second subscribes the authenticated SetupIntent's customer.

class HttpsError extends Error {
  code: string;
  details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = 'HttpsError';
  }
}

jest.mock('firebase-functions/v2/https', () => ({
  onCall: (optsOrHandler: unknown, handler?: unknown) =>
    typeof optsOrHandler === 'function' ? optsOrHandler : handler,
  HttpsError,
}));

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

const mockSetupIntentsCreate = jest.fn();
const mockSetupIntentsRetrieve = jest.fn();
const mockCustomersCreate = jest.fn();
const mockCustomersRetrieve = jest.fn();
const mockCustomersDel = jest.fn();
const mockSubscriptionsCreate = jest.fn();
const mockSubscriptionsList = jest.fn();
const mockCustomersList = jest.fn();
const mockCustomersSearch = jest.fn();

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    setupIntents: {
      create: (...args: unknown[]) => mockSetupIntentsCreate(...args),
      retrieve: (...args: unknown[]) => mockSetupIntentsRetrieve(...args),
    },
    customers: {
      create: (...args: unknown[]) => mockCustomersCreate(...args),
      retrieve: (...args: unknown[]) => mockCustomersRetrieve(...args),
      list: (...args: unknown[]) => mockCustomersList(...args),
      search: (...args: unknown[]) => mockCustomersSearch(...args),
      del: (...args: unknown[]) => mockCustomersDel(...args),
    },
    subscriptions: {
      create: (...args: unknown[]) => mockSubscriptionsCreate(...args),
      list: (...args: unknown[]) => mockSubscriptionsList(...args),
    },
  })),
);

import {
  CARD_AUTHENTICATION_REQUIRED_MESSAGE,
  CARD_REQUIRES_ACTION_MESSAGE,
  CHECKOUT_SETUP_PURPOSE,
  type CardValidationClient,
} from '../../api/cardValidation';
import { CARD_NOT_CONFIRMED_MESSAGE } from '../../api/checkoutCardSetup';
import {
  initializeTierCustomer,
  initializeCustomer,
  failedBeforeSubscription,
} from '../../api/stripe';

const client = () =>
  ({
    setupIntents: {
      create: (...args: unknown[]) => mockSetupIntentsCreate(...args),
    },
    customers: { del: (...args: unknown[]) => mockCustomersDel(...args) },
  }) as unknown as CardValidationClient;

// Shape matching what the Stripe SDK throws for a declined card. mapStripeError
// duck-types on `type`, so this exercises the real classification path.
const cardError = (message: string, declineCode = 'generic_decline') =>
  Object.assign(new Error(message), {
    type: 'StripeCardError',
    code: 'card_declined',
    decline_code: declineCode,
    requestId: 'req_123',
    message,
  });

describe('initializeTierCustomer with a card that needs 3-D Secure', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = 'sk_test';
    process.env.STRIPE_API_VERSION = '2026-01-28.clover';
    process.env.STRIPE_PRICE_TRAD_STARTER = 'price_starter';
    mockCustomersCreate.mockResolvedValue({ id: 'cus_1' });
    mockCustomersList.mockResolvedValue({ data: [], has_more: false });
    mockCustomersSearch.mockResolvedValue({ data: [], has_more: false });
    mockSubscriptionsList.mockResolvedValue({ data: [] });
    mockCustomersDel.mockResolvedValue({ id: 'cus_1', deleted: true });
    mockSubscriptionsCreate.mockResolvedValue({
      id: 'sub_1',
      status: 'trialing',
      items: { data: [{ id: 'si_1', plan: { id: 'price_starter' } }] },
    });
  });

  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it('S4 first call: a card needing 3-D Secure → the browser step, NO subscription, customer kept', async () => {
    mockSetupIntentsCreate.mockResolvedValue({
      id: 'seti_3ds',
      status: 'requires_action',
      client_secret: 'seti_3ds_secret_x',
    });

    const err = await initializeTierCustomer(
      'op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month',
    ).catch((e: unknown) => e);

    expect(err).toMatchObject({
      message: CARD_AUTHENTICATION_REQUIRED_MESSAGE,
      details: { reason: 'card-authentication-required', setupIntentId: 'seti_3ds' },
    });
    // Before any subscription: the callable frees its lock for the round trip.
    expect(failedBeforeSubscription(err)).toBe(true);
    expect(mockSetupIntentsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { userId: 'user_1', purpose: CHECKOUT_SETUP_PURPOSE } }),
    );
    expect(mockSubscriptionsCreate).not.toHaveBeenCalled();
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  const authenticatedSetup = (status = 'succeeded') => ({
    id: 'seti_3ds',
    status,
    customer: 'cus_3ds',
    payment_method: 'pm_1',
    created: Math.floor(Date.now() / 1000) - 30,
    metadata: { userId: 'user_1', purpose: CHECKOUT_SETUP_PURPOSE },
  });

  it('S4 second call: subscribes the authenticated customer, creating no customer and no SetupIntent', async () => {
    mockSetupIntentsRetrieve.mockResolvedValue(authenticatedSetup());
    mockCustomersRetrieve.mockResolvedValue({
      id: 'cus_3ds',
      invoice_settings: { default_payment_method: 'pm_1' },
    });
    const beforeCreate = jest.fn(async () => undefined);

    const meta = await initializeTierCustomer(
      'op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month',
      { key: '1700000000000', beforeCreate },
      'seti_3ds',
    );

    expect(mockCustomersCreate).not.toHaveBeenCalled();
    expect(mockSetupIntentsCreate).not.toHaveBeenCalled();
    expect(beforeCreate).toHaveBeenCalledTimes(1);
    expect(mockSubscriptionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ customer: 'cus_3ds', trial_period_days: 7 }),
      {
        idempotencyKey: 'tiersub-user_1-traditional-starter-month-1700000000000',
        timeout: 20_000,
        maxNetworkRetries: 0,
      },
    );
    expect(meta).toMatchObject({ customerId: 'cus_3ds', subscriptionId: 'sub_1' });
  });

  it('S4 second call: authentication not completed → NO subscription, its customer deleted, lock freeable', async () => {
    mockSetupIntentsRetrieve.mockResolvedValue(authenticatedSetup('requires_payment_method'));

    const err = await initializeTierCustomer(
      'op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month',
      { key: '1700000000000', beforeCreate: async () => undefined },
      'seti_3ds',
    ).catch((e: unknown) => e);

    expect(err).toMatchObject({ message: CARD_NOT_CONFIRMED_MESSAGE });
    expect(failedBeforeSubscription(err)).toBe(true);
    expect(mockSubscriptionsCreate).not.toHaveBeenCalled();
    expect(mockCustomersDel).toHaveBeenCalledWith('cus_3ds');
  });

  it('S4 second call: the lock lost before the create → NO subscription, the shared customer kept', async () => {
    mockSetupIntentsRetrieve.mockResolvedValue(authenticatedSetup());
    mockCustomersRetrieve.mockResolvedValue({
      id: 'cus_3ds',
      invoice_settings: { default_payment_method: 'pm_1' },
    });
    const lost = Object.assign(new Error('lock lost'), { code: 'aborted' });

    const err = await initializeTierCustomer(
      'op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month',
      { key: '1700000000000', beforeCreate: async () => { throw lost; } },
      'seti_3ds',
    ).catch((e: unknown) => e);

    expect(err).toBe(lost);
    expect(failedBeforeSubscription(err)).toBe(true);
    expect(mockSubscriptionsCreate).not.toHaveBeenCalled();
    // Review M3: every retry with this SetupIntent shares its customer, and the
    // retry that took the lock over may have subscribed it: never deleted here.
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('S4 review M3: a create Stripe refuses outright keeps the shared customer too', async () => {
    mockSetupIntentsRetrieve.mockResolvedValue(authenticatedSetup());
    mockCustomersRetrieve.mockResolvedValue({
      id: 'cus_3ds',
      invoice_settings: { default_payment_method: 'pm_1' },
    });
    mockSubscriptionsCreate.mockRejectedValue(
      Object.assign(new Error('No such price'), { type: 'StripeInvalidRequestError', statusCode: 400 }),
    );

    const err = await initializeTierCustomer(
      'op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month',
      { key: '1700000000000', beforeCreate: async () => undefined },
      'seti_3ds',
    ).catch((e: unknown) => e);

    expect(failedBeforeSubscription(err)).toBe(true);
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('S4 review M1: a checkout customer carries the operator, so an abandoned one can be found', async () => {
    mockSetupIntentsCreate.mockResolvedValue({ status: 'succeeded' });

    await initializeTierCustomer('op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month');

    expect(mockCustomersCreate).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: { userId: 'user_1', purpose: CHECKOUT_SETUP_PURPOSE } }),
      expect.anything(),
    );
  });

  it("S4 review: the first call sweeps this operator's old abandoned customer by email, before creating its own", async () => {
    const nowS = Math.floor(Date.now() / 1000);
    const tag = { userId: 'user_1', purpose: CHECKOUT_SETUP_PURPOSE };
    mockCustomersList.mockResolvedValue({
      has_more: false,
      data: [
        { id: 'cus_old', created: nowS - 2 * 60 * 60, metadata: tag },
        { id: 'cus_recent', created: nowS - 60, metadata: tag },
        { id: 'cus_other', created: nowS - 2 * 60 * 60, metadata: { ...tag, userId: 'user_2' } },
      ],
    });
    const order: string[] = [];
    mockCustomersDel.mockImplementation(async (id: string) => {
      order.push(`del:${id}`);
      return { id, deleted: true };
    });
    mockCustomersCreate.mockImplementation(async () => {
      order.push('create');
      return { id: 'cus_1' };
    });
    mockSetupIntentsCreate.mockResolvedValue({ status: 'succeeded' });

    await initializeTierCustomer('op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month');

    expect(mockCustomersList).toHaveBeenCalledWith(expect.objectContaining({ email: 'op@example.com' }));
    expect(order).toEqual(['del:cus_old', 'create']);
  });

  it('S4 review: the second call sweeps nothing (its SetupIntent names the customer to use)', async () => {
    mockSetupIntentsRetrieve.mockResolvedValue(authenticatedSetup());
    mockCustomersRetrieve.mockResolvedValue({
      id: 'cus_3ds',
      invoice_settings: { default_payment_method: 'pm_1' },
    });

    await initializeTierCustomer(
      'op@example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month',
      { key: '1700000000000', beforeCreate: async () => undefined },
      'seti_3ds',
    );

    expect(mockCustomersList).not.toHaveBeenCalled();
    expect(mockCustomersSearch).not.toHaveBeenCalled();
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('S4 review L1: creates the checkout customer with the email lowercased, which every sweep lists', async () => {
    mockSetupIntentsCreate.mockResolvedValue({ status: 'succeeded' });

    await initializeTierCustomer('Op@Example.com', 'pm_1', 'traditional', 'starter', 'user_1', 'month');

    expect(mockCustomersCreate).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'op@example.com' }),
      expect.anything(),
    );
  });
});
