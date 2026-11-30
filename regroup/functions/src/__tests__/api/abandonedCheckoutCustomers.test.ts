// S4 review M1: a customer a 3-D Secure step left behind (email + card, no
// subscription) is deleted on the operator's next checkout and at account
// deletion. Only an operator's own tagged customer with no subscription ever.

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
jest.mock('firebase-functions/v2/https', () => ({ HttpsError: class extends Error {} }));

import { logger } from 'firebase-functions';
import {
  discardAbandonedCheckoutCustomers,
  type AbandonedCheckoutClient,
} from '../../api/abandonedCheckoutCustomers';
import { CHECKOUT_SETUP_PURPOSE } from '../../api/cardValidation';
import { SETUP_AUTHENTICATION_WINDOW_MS } from '../../api/checkoutCardSetup';

const NOW = 1_800_000_000_000;
const OLD = Math.floor((NOW - SETUP_AUTHENTICATION_WINDOW_MS) / 1000) - 60;
const RECENT = Math.floor(NOW / 1000) - 60;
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

beforeEach(() => {
  jest.clearAllMocks();
  mockSubs.mockResolvedValue({ data: [] });
  mockDel.mockResolvedValue({ deleted: true });
});

describe("checkout's sweep (by email, under the lock)", () => {
  it('deletes an old tagged customer with no subscription', async () => {
    mockList.mockResolvedValue({ data: [customer('cus_old', OLD)] });
    await expect(
      discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', now: NOW }),
    ).resolves.toBe(1);
    expect(mockList).toHaveBeenCalledWith({ email: 'op@x.com', limit: 20 });
    expect(mockSubs).toHaveBeenCalledWith({ customer: 'cus_old', status: 'all', limit: 1 });
    expect(mockDel).toHaveBeenCalledWith('cus_old');
  });

  it('leaves one whose SetupIntent a second call may still use (another tab)', async () => {
    mockList.mockResolvedValue({ data: [customer('cus_recent', RECENT)] });
    await discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', now: NOW });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('leaves a customer any subscription was made on, even an ended one', async () => {
    mockList.mockResolvedValue({ data: [customer('cus_paid', OLD)] });
    mockSubs.mockResolvedValue({ data: [{ id: 'sub_1', status: 'canceled' }] });
    await discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', now: NOW });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it.each([
    ['another operator', { userId: 'u2', purpose: CHECKOUT_SETUP_PURPOSE }],
    ['an untagged customer (rent autopay, legacy)', {}],
    ['no purpose', { userId: 'u1' }],
  ])('leaves %s with the same email alone', async (_label, metadata) => {
    mockList.mockResolvedValue({ data: [customer('cus_x', OLD, metadata)] });
    await discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', now: NOW });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('never throws: a Stripe failure is logged by uid and type', async () => {
    mockList.mockRejectedValue(Object.assign(new Error('op@x.com down'), { type: 'StripeAPIError' }));
    await expect(
      discardAbandonedCheckoutCustomers(client, 'u1', { email: 'op@x.com', now: NOW }),
    ).resolves.toBe(0);
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls);
    expect(logged).toContain('StripeAPIError');
    expect(logged).not.toContain('op@x.com');
  });
});

describe("account deletion's sweep (by metadata search, any age)", () => {
  it('deletes every tagged customer with no subscription, recent ones too', async () => {
    mockSearch.mockResolvedValue({ data: [customer('cus_a', RECENT), customer('cus_b', OLD)] });
    await expect(discardAbandonedCheckoutCustomers(client, 'u1')).resolves.toBe(2);
    expect(mockSearch).toHaveBeenCalledWith({
      query: `metadata['userId']:'u1' AND metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}'`,
      limit: 20,
    });
    expect(mockList).not.toHaveBeenCalled();
  });

  it('refuses a uid that could break out of the search query', async () => {
    await expect(discardAbandonedCheckoutCustomers(client, "u1' OR '1")).resolves.toBe(0);
    expect(mockSearch).not.toHaveBeenCalled();
  });
});
