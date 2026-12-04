// S4 review M1: a customer a 3-D Secure step left behind (email + card, no
// subscription) is deleted on the operator's next checkout, after a checkout
// succeeds, and at account deletion. Only an operator's own tagged customer
// with no subscription ever.

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
jest.mock('firebase-functions/v2/https', () => ({ HttpsError: class extends Error {} }));

const mockStripeConstructor = jest.fn();
// A plain constructor, not jest.fn(): beforeEach's resetAllMocks would wipe it.
jest.mock('stripe', () =>
  function FakeStripe(...args: unknown[]) {
    mockStripeConstructor(...args);
    return {
      customers: {
        list: (...a: unknown[]) => mockList(...a),
        search: (...a: unknown[]) => mockSearch(...a),
        del: (...a: unknown[]) => mockDel(...a),
      },
      subscriptions: { list: (...a: unknown[]) => mockSubs(...a) },
    };
  },
);

import { logger } from 'firebase-functions';
import {
  AFTER_CHECKOUT_SWEEP_CAP_MS,
  discardAbandonedCheckoutCustomers,
  discardCheckoutCustomersQuickly,
  type AbandonedCheckoutClient,
} from '../../api/abandonedCheckoutCustomers';
import { CHECKOUT_SETUP_PURPOSE } from '../../api/cardValidation';
import { SETUP_AUTHENTICATION_WINDOW_MS } from '../../api/checkoutCardSetup';

const NOW = 1_800_000_000_000;
const CUTOFF = NOW - SETUP_AUTHENTICATION_WINDOW_MS;
const OLD = Math.floor(CUTOFF / 1000) - 60;
const RECENT = Math.floor(NOW / 1000) - 60;
const QUERY = `metadata['userId']:'u1' AND metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}'`;
const mockList = jest.fn();
const mockSearch = jest.fn();
const mockDel = jest.fn();
const mockSubs = jest.fn();
const client = {
  customers: {
    list: (...a: unknown[]) => mockList(...a),
    search: (...a: unknown[]) => mockSearch(...a),
    del: (...a: unknown[]) => mockDel(...a),
  },
  subscriptions: { list: (...a: unknown[]) => mockSubs(...a) },
} as unknown as AbandonedCheckoutClient;

const customer = (id: string, created: number, metadata: object = { userId: 'u1', purpose: CHECKOUT_SETUP_PURPOSE }) => ({
  id,
  created,
  metadata,
});
const page = (data: object[], more: object = {}) => ({ data, has_more: false, ...more });
const checkoutSweep = () =>
  discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', createdBefore: CUTOFF });

beforeEach(() => {
  jest.resetAllMocks();
  mockList.mockResolvedValue(page([]));
  mockSearch.mockResolvedValue(page([]));
  mockSubs.mockResolvedValue({ data: [] });
  mockDel.mockResolvedValue({ deleted: true });
});

describe("checkout's sweep (by email and search, under the lock)", () => {
  it('deletes an old tagged customer with no subscription', async () => {
    mockList.mockResolvedValue(page([customer('cus_old', OLD)]));
    await expect(checkoutSweep()).resolves.toBe(1);
    expect(mockList).toHaveBeenCalledWith({ email: 'op@x.com', limit: 100 });
    expect(mockSubs).toHaveBeenCalledWith({ customer: 'cus_old', status: 'all', limit: 1 });
    expect(mockDel).toHaveBeenCalledWith('cus_old');
  });

  it('leaves one whose SetupIntent a second call may still use (another tab)', async () => {
    mockList.mockResolvedValue(page([customer('cus_recent', RECENT)]));
    await checkoutSweep();
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('leaves a customer any subscription was made on, even an ended one', async () => {
    mockList.mockResolvedValue(page([customer('cus_paid', OLD)]));
    mockSubs.mockResolvedValue({ data: [{ id: 'sub_1', status: 'canceled' }] });
    await checkoutSweep();
    expect(mockDel).not.toHaveBeenCalled();
  });

  it.each([
    ['another operator', { userId: 'u2', purpose: CHECKOUT_SETUP_PURPOSE }],
    ['an untagged customer (rent autopay, legacy)', {}],
    ['no purpose', { userId: 'u1' }],
  ])('leaves %s with the same email alone', async (_label, metadata) => {
    mockList.mockResolvedValue(page([customer('cus_x', OLD, metadata)]));
    await checkoutSweep();
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('never throws: a Stripe failure is logged by uid and type, with the message redacted', async () => {
    mockList.mockRejectedValue(Object.assign(new Error('op@x.com down'), { type: 'StripeAPIError' }));
    await expect(checkoutSweep()).resolves.toBe(0);
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls);
    expect(logged).toContain('StripeAPIError');
    expect(logged).toContain('[email] down');
    expect(logged).not.toContain('op@x.com');
  });

  it('L-A: finds a customer made with another email (or other case) through the metadata search', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_case', OLD)]));
    await expect(checkoutSweep()).resolves.toBe(1);
    expect(mockSearch).toHaveBeenCalledWith({ query: QUERY, limit: 100 });
    expect(mockDel).toHaveBeenCalledWith('cus_case');
  });

  it('checks a customer both lookups find once', async () => {
    mockList.mockResolvedValue(page([customer('cus_old', OLD)]));
    mockSearch.mockResolvedValue(page([customer('cus_old', OLD)]));
    await expect(checkoutSweep()).resolves.toBe(1);
    expect(mockDel).toHaveBeenCalledTimes(1);
  });
});

describe("the sweep after a checkout succeeded (any age, keeps the subscribed customer)", () => {
  const afterCheckout = () =>
    discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', keep: 'cus_new' });

  it('deletes a recent abandoned customer but never the one just subscribed', async () => {
    mockList.mockResolvedValue(page([customer('cus_new', RECENT), customer('cus_left', RECENT)]));
    await expect(afterCheckout()).resolves.toBe(1);
    expect(mockDel).toHaveBeenCalledWith('cus_left');
    expect(mockDel).not.toHaveBeenCalledWith('cus_new');
    expect(mockSubs).not.toHaveBeenCalledWith(expect.objectContaining({ customer: 'cus_new' }));
  });
});

describe("account deletion's sweep (strict, any age)", () => {
  const strict = (email?: string) => discardAbandonedCheckoutCustomers(client, 'u1', { email, strict: true });

  it('deletes every tagged customer with no subscription, recent ones too', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_a', RECENT), customer('cus_b', OLD)]));
    await expect(discardAbandonedCheckoutCustomers(client, 'u1')).resolves.toBe(2);
    expect(mockSearch).toHaveBeenCalledWith({ query: QUERY, limit: 100 });
    expect(mockList).not.toHaveBeenCalled();
  });

  it('refuses a uid that could break out of the search query', async () => {
    await expect(discardAbandonedCheckoutCustomers(client, "u1' OR '1")).resolves.toBe(0);
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('skips a subscribed customer and another uid’s customer that the search returns', async () => {
    mockSearch.mockResolvedValue(
      page([
        customer('cus_paid', RECENT),
        customer('cus_other', RECENT, { userId: 'u2', purpose: CHECKOUT_SETUP_PURPOSE }),
        customer('cus_left', RECENT),
      ]),
    );
    mockSubs.mockImplementation(async ({ customer: id }: { customer: string }) => ({
      data: id === 'cus_paid' ? [{ id: 'sub_1', status: 'active' }] : [],
    }));
    await expect(strict()).resolves.toBe(1);
    expect(mockDel.mock.calls).toEqual([['cus_left']]);
  });

  it('lists by email too, which sees a customer the lagging search misses', async () => {
    mockList.mockResolvedValue(page([customer('cus_fresh', RECENT)]));
    await expect(strict('op@x.com')).resolves.toBe(1);
    expect(mockList).toHaveBeenCalledWith({ email: 'op@x.com', limit: 100 });
    expect(mockDel).toHaveBeenCalledWith('cus_fresh');
  });

  it('pages through both lookups', async () => {
    mockSearch
      .mockResolvedValueOnce(page([customer('cus_1', OLD)], { has_more: true, next_page: 'p2' }))
      .mockResolvedValueOnce(page([customer('cus_2', OLD)]));
    mockList
      .mockResolvedValueOnce(page([customer('cus_3', OLD)], { has_more: true }))
      .mockResolvedValueOnce(page([customer('cus_4', OLD)]));
    await expect(strict('op@x.com')).resolves.toBe(4);
    expect(mockSearch).toHaveBeenLastCalledWith({ query: QUERY, limit: 100, page: 'p2' });
    expect(mockList).toHaveBeenLastCalledWith({ email: 'op@x.com', limit: 100, starting_after: 'cus_3' });
  });

  it('one failed delete does not stop the rest, then throws so the step resumes', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_a', OLD), customer('cus_b', OLD)]));
    mockDel.mockImplementation(async (id: string) => {
      if (id === 'cus_a') throw Object.assign(new Error('boom'), { type: 'StripeAPIError' });
      return { deleted: true };
    });
    await expect(strict()).rejects.toThrow(/cus_a/);
    expect(mockDel).toHaveBeenCalledWith('cus_b');
  });

  it('throws when the lookup fails', async () => {
    mockSearch.mockRejectedValue(Object.assign(new Error('down'), { type: 'StripeAPIError' }));
    await expect(strict()).rejects.toThrow('down');
  });

  it('counts a customer Stripe already deleted as done (a resumed run)', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_gone', OLD)]));
    mockDel.mockRejectedValue(
      Object.assign(new Error('No such customer'), {
        type: 'StripeInvalidRequestError',
        statusCode: 404,
        code: 'resource_missing',
      }),
    );
    await expect(strict()).resolves.toBe(1);
  });
});

describe('S4 re-review', () => {
  it('L1: lists the email as given and lowercased (the list is case-sensitive; the search lags)', async () => {
    mockList.mockImplementation(async ({ email }: { email: string }) =>
      page(email === 'op@x.com' ? [customer('cus_lower', OLD)] : []),
    );
    await expect(
      discardAbandonedCheckoutCustomers(client, 'u1', { email: 'Op@X.com', keep: 'cus_new' }),
    ).resolves.toBe(1);
    expect(mockList).toHaveBeenCalledWith({ email: 'Op@X.com', limit: 100 });
    expect(mockList).toHaveBeenCalledWith({ email: 'op@x.com', limit: 100 });
  });

  it("L5: a uid the search can't quote is still swept by email, and deletion isn't blocked", async () => {
    const odd = "u'1";
    mockList.mockResolvedValue(page([customer('cus_odd', OLD, { userId: odd, purpose: CHECKOUT_SETUP_PURPOSE })]));
    await expect(
      discardAbandonedCheckoutCustomers(client, odd, { email: 'op@x.com', strict: true }),
    ).resolves.toBe(1);
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('M1: the post-checkout sweep uses a short client with no retries', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
    mockList.mockResolvedValue(page([customer('cus_left', RECENT)]));
    await expect(discardCheckoutCustomersQuickly('u1', { email: 'op@x.com', keep: 'cus_new' })).resolves.toBe(1);
    expect(mockStripeConstructor).toHaveBeenCalledWith(
      'sk_test_x',
      expect.objectContaining({ timeout: 8000, maxNetworkRetries: 0 }),
    );
  });

  it('M1: the post-checkout sweep gives up at its cap, so a slow Stripe cannot time the checkout out', async () => {
    jest.useFakeTimers();
    try {
      mockSearch.mockReturnValue(new Promise(() => undefined));
      const swept = discardCheckoutCustomersQuickly('u1', { email: 'op@x.com', keep: 'cus_new' }, client);
      jest.advanceTimersByTime(AFTER_CHECKOUT_SWEEP_CAP_MS);
      await expect(swept).resolves.toBe(0);
      expect(logger.warn).toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });

  it('M1: the post-checkout sweep never throws, even if asked to be strict', async () => {
    mockSearch.mockRejectedValue(new Error('down'));
    await expect(
      discardCheckoutCustomersQuickly('u1', { email: 'op@x.com', strict: true }, client),
    ).resolves.toBe(0);
  });
});
