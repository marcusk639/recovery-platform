// A subscription create that Stripe refuses outright (isStripeRefusal: a
// missing customer, an archived price) made no subscription. Checkout
// and Reactivate mark it as failing before any subscription, so the callable
// frees its lock at once, and map it to a sanitized failed-precondition.
// Anything Stripe may still have acted on (409 idempotency conflict, 429, 5xx,
// a timeout) stays ambiguous: unmarked, the lock kept.

const mockLoggerError = jest.fn();
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: (...a: unknown[]) => mockLoggerError(...a) },
}));

const mockSubscriptionsCreate = jest.fn();
const mockCustomersCreate = jest.fn();
const mockCustomersDel = jest.fn();
const mockCustomersRetrieve = jest.fn();
const mockSetupIntentsCreate = jest.fn();

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    subscriptions: { create: (...args: unknown[]) => mockSubscriptionsCreate(...args) },
    customers: {
      create: (...args: unknown[]) => mockCustomersCreate(...args),
      del: (...args: unknown[]) => mockCustomersDel(...args),
      retrieve: (...args: unknown[]) => mockCustomersRetrieve(...args),
    },
    setupIntents: { create: (...args: unknown[]) => mockSetupIntentsCreate(...args) },
  })),
);

import {
  failedBeforeSubscription,
  initializeTierCustomer,
  reactivateSubscription,
} from '../../api/stripe';
import OperatorSubscription from '../../entities/OperatorSubscription';
import { isStripeRefusal, STRIPE_REFUSAL_MESSAGES, stripeRefusalError } from '../../util/stripe';

/** Shaped as stripe-node builds its errors: type, HTTP status, code, request id. */
const stripeError = (type: string, statusCode: number, extra: object = {}) =>
  Object.assign(new Error(`Stripe says: op@test.com price_starter (${statusCode})`), {
    type,
    statusCode,
    requestId: 'req_123',
    ...extra,
  });
const NO_PAYMENT_METHOD = () =>
  stripeError('StripeInvalidRequestError', 400, { code: 'resource_missing', param: 'customer' });
const ARCHIVED_PRICE = () =>
  stripeError('StripeInvalidRequestError', 400, { param: 'items[0][price]' });
const DECLINED = () =>
  stripeError('StripeCardError', 402, { code: 'card_declined', decline_code: 'generic_decline' });
const KEY_IN_USE = () =>
  stripeError('StripeInvalidRequestError', 409, { code: 'idempotency_key_in_use' });
const STRIPE_DOWN = () => stripeError('StripeAPIError', 500);

const caught = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => e,
  );
const checkout = () =>
  initializeTierCustomer('op@test.com', 'pm_1', 'traditional', 'starter', 'uid_1');

beforeEach(() => {
  jest.clearAllMocks();
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  process.env.STRIPE_PRICE_TRAD_STARTER = 'price_starter';
  mockCustomersCreate.mockResolvedValue({ id: 'cus_1' });
  mockCustomersDel.mockResolvedValue({ id: 'cus_1', deleted: true });
  mockCustomersRetrieve.mockResolvedValue({ id: 'cus_stored' });
  mockSetupIntentsCreate.mockResolvedValue({ status: 'succeeded' });
});
afterEach(() => delete process.env.STRIPE_PRICE_TRAD_STARTER);

describe('isStripeRefusal', () => {
  it('is true for card and invalid-request errors Stripe answered with 400, 402 or 404', () => {
    expect(isStripeRefusal(NO_PAYMENT_METHOD())).toBe(true);
    expect(isStripeRefusal(ARCHIVED_PRICE())).toBe(true);
    expect(isStripeRefusal(DECLINED())).toBe(true);
    expect(isStripeRefusal(stripeError('StripeInvalidRequestError', 404))).toBe(true);
  });

  it('is false whenever Stripe may have acted on the request', () => {
    expect(isStripeRefusal(KEY_IN_USE())).toBe(false);
    expect(isStripeRefusal(stripeError('StripeInvalidRequestError', 400, { code: 'idempotency_key_in_use' }))).toBe(false);
    expect(isStripeRefusal(stripeError('StripeRateLimitError', 429))).toBe(false);
    expect(isStripeRefusal(STRIPE_DOWN())).toBe(false);
    expect(isStripeRefusal(stripeError('StripeConnectionError', 0))).toBe(false);
    expect(isStripeRefusal(stripeError('StripeIdempotencyError', 400))).toBe(false);
    expect(isStripeRefusal(stripeError('StripeAuthenticationError', 401))).toBe(false);
  });

  // The status decides on its own: a refusal type answered with any other
  // status may follow a request Stripe acted on.
  it.each([
    ['StripeInvalidRequestError', 409, {}],
    ['StripeInvalidRequestError', 409, { code: 'lock_timeout' }],
    ['StripeInvalidRequestError', 403, {}],
    ['StripeInvalidRequestError', 429, {}],
    ['StripeInvalidRequestError', 500, {}],
    ['StripeCardError', 500, { code: 'card_declined' }],
  ])('is false for %s answered %i %o', (type, status, extra) => {
    expect(isStripeRefusal(stripeError(type, status, extra))).toBe(false);
  });

  it('is false for a refusal-shaped error with no HTTP status, and for anything else', () => {
    expect(isStripeRefusal(Object.assign(new Error('x'), { type: 'StripeCardError' }))).toBe(false);
    expect(isStripeRefusal(new Error('Request timed out'))).toBe(false);
    expect(isStripeRefusal(undefined)).toBe(false);
  });
});

describe('stripeRefusalError', () => {
  it("maps a refusal to failed-precondition with Regroup's message, never Stripe's", () => {
    const declined = stripeRefusalError(DECLINED(), 'checkout', 'uid_1');
    expect(declined).toMatchObject({
      code: 'failed-precondition',
      message: STRIPE_REFUSAL_MESSAGES.checkout.card,
    });
    const refused = stripeRefusalError(NO_PAYMENT_METHOD(), 'reactivate', 'uid_1');
    expect(refused).toMatchObject({
      code: 'failed-precondition',
      message: STRIPE_REFUSAL_MESSAGES.reactivate.request,
    });
  });

  // Another card can't fix a price Stripe refuses (archived, or a wrong id):
  // the operator is sent to support instead of into a retry loop.
  it.each(['checkout', 'reactivate'] as const)(
    '%s: a refusal about the price says the plan is unavailable, not "try another card"',
    (flow) => {
      expect(stripeRefusalError(ARCHIVED_PRICE(), flow, 'uid_1')).toMatchObject({
        code: 'failed-precondition',
        message: STRIPE_REFUSAL_MESSAGES[flow].plan,
      });
      const noSuchPrice = stripeError('StripeInvalidRequestError', 400, {
        code: 'resource_missing',
        param: 'items[0][price]',
      });
      expect(stripeRefusalError(noSuchPrice, flow, 'uid_1')?.message).toBe(
        STRIPE_REFUSAL_MESSAGES[flow].plan,
      );
    },
  );

  it.each([
    ['items', 'plan'],
    ['price', 'plan'],
    ['items[0][price]', 'plan'],
    ['default_payment_method', 'request'],
    ['payment_behavior', 'request'],
    ['customer', 'request'],
  ] as const)('an invalid request about %s gets the %s message', (param, kind) => {
    const refusal = stripeError('StripeInvalidRequestError', 400, { param });
    expect(stripeRefusalError(refusal, 'checkout', 'uid_1')?.message).toBe(
      STRIPE_REFUSAL_MESSAGES.checkout[kind],
    );
  });

  it("a card error is the card's, whatever its param", () => {
    const declined = stripeError('StripeCardError', 402, { param: 'items[0][price]' });
    expect(stripeRefusalError(declined, 'checkout', 'uid_1')?.message).toBe(
      STRIPE_REFUSAL_MESSAGES.checkout.card,
    );
  });

  it('logs the decline code of a card error', () => {
    stripeRefusalError(DECLINED(), 'checkout', 'uid_1');
    expect(mockLoggerError.mock.calls[0][1]).toMatchObject({
      type: 'StripeCardError',
      statusCode: 402,
      code: 'card_declined',
      declineCode: 'generic_decline',
    });
  });

  it("logs the error's ids for support, without its message (which can carry an email)", () => {
    stripeRefusalError(NO_PAYMENT_METHOD(), 'checkout', 'uid_1');
    expect(mockLoggerError).toHaveBeenCalledTimes(1);
    const [, fields] = mockLoggerError.mock.calls[0];
    expect(fields).toEqual({
      flow: 'checkout',
      userId: 'uid_1',
      type: 'StripeInvalidRequestError',
      statusCode: 400,
      code: 'resource_missing',
      param: 'customer',
      requestId: 'req_123',
    });
    expect(JSON.stringify(mockLoggerError.mock.calls)).not.toMatch(/op@test\.com|Stripe says/);
  });

  it('is null for anything that is not a refusal, which stays internal', () => {
    expect(stripeRefusalError(STRIPE_DOWN(), 'checkout', 'uid_1')).toBeNull();
    expect(stripeRefusalError(KEY_IN_USE(), 'checkout', 'uid_1')).toBeNull();
    expect(stripeRefusalError(new Error('x'), 'checkout', 'uid_1')).toBeNull();
    expect(mockLoggerError).not.toHaveBeenCalled();
  });
});

describe('initializeTierCustomer when Stripe refuses the subscription create', () => {
  it.each([
    ['no default payment method', NO_PAYMENT_METHOD],
    ['an archived price', ARCHIVED_PRICE],
    ['a declined card', DECLINED],
  ])('%s: marked before any subscription, and the unused customer is deleted', async (_, make) => {
    const refusal = make();
    mockSubscriptionsCreate.mockRejectedValue(refusal);
    const error = await caught(checkout());
    expect(error).toBe(refusal);
    expect(failedBeforeSubscription(error)).toBe(true);
    expect(mockCustomersDel).toHaveBeenCalledWith('cus_1');
  });

  it('still marks the refusal when deleting the customer fails too', async () => {
    mockSubscriptionsCreate.mockRejectedValue(NO_PAYMENT_METHOD());
    mockCustomersDel.mockRejectedValue(new Error('stripe down'));
    const error = await caught(checkout());
    expect(failedBeforeSubscription(error)).toBe(true);
  });

  it.each([
    ['an idempotency conflict (409)', KEY_IN_USE],
    ['a Stripe 5xx', STRIPE_DOWN],
    ['a timeout (no HTTP status)', () => new Error('Request timed out')],
    ['a connection error', () => stripeError('StripeConnectionError', 0)],
  ])('%s is NOT marked, and the customer is kept: Stripe may have made it', async (_, make) => {
    mockSubscriptionsCreate.mockRejectedValue(make());
    const error = await caught(checkout());
    expect(failedBeforeSubscription(error)).toBe(false);
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('the success path is unchanged', async () => {
    mockSubscriptionsCreate.mockResolvedValue({
      id: 'sub_1',
      status: 'trialing',
      items: { data: [{ id: 'si_1', current_period_end: 1700000000 }] },
    });
    await expect(checkout()).resolves.toMatchObject({
      customerId: 'cus_1',
      subscriptionId: 'sub_1',
      status: 'trialing',
    });
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });
});

describe("reactivateSubscription's tier create when Stripe refuses it", () => {
  const stored = () =>
    Object.assign(new OperatorSubscription(), {
      houseType: 'traditional',
      tier: 'starter',
      customerId: 'cus_stored',
    });
  const restart = () => reactivateSubscription('cus_stored', stored(), 'uid_1');

  it("is marked before any subscription, and the stored customer is never deleted", async () => {
    const refusal = NO_PAYMENT_METHOD();
    mockSubscriptionsCreate.mockRejectedValue(refusal);
    const error = await caught(restart());
    expect(error).toBe(refusal);
    expect(failedBeforeSubscription(error)).toBe(true);
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('a Stripe 5xx is NOT marked', async () => {
    mockSubscriptionsCreate.mockRejectedValue(STRIPE_DOWN());
    expect(failedBeforeSubscription(await caught(restart()))).toBe(false);
  });

  // With no trial and Stripe's default payment_behavior, a decline normally
  // comes back as an incomplete subscription, not an error; a 402 that does
  // come back made nothing, and is told as the card on file.
  it('a declined card (402) is marked, and told as the card on file', async () => {
    const declined = DECLINED();
    mockSubscriptionsCreate.mockRejectedValue(declined);
    const error = await caught(restart());
    expect(failedBeforeSubscription(error)).toBe(true);
    expect(stripeRefusalError(error, 'reactivate', 'uid_1')?.message).toBe(
      STRIPE_REFUSAL_MESSAGES.reactivate.card,
    );
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  // The tier-less (legacy two-item) branch is unreachable from the callable,
  // which refuses tier-less records first; it is left as it was: unmarked.
  it('the legacy two-item branch leaves a refusal unmarked, as before', async () => {
    mockSubscriptionsCreate.mockRejectedValue(NO_PAYMENT_METHOD());
    const legacy = Object.assign(new OperatorSubscription(), { customerId: 'cus_stored', houses: {} });
    const error = await caught(reactivateSubscription('cus_stored', legacy, 'uid_1'));
    expect(error).toBeTruthy();
    expect(failedBeforeSubscription(error)).toBe(false);
  });
});
