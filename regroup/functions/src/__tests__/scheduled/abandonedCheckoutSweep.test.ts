// Owner decision on #352 (L2, "Yes, before launch"): a daily job deletes the
// Stripe customers abandoned 3-D Secure steps left (the operator's email and
// card, no subscription) for operators who never check out again or delete
// their account. Only a tagged checkout customer over 24 h old that never had
// a subscription of any status is deleted.

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: unknown) => handler,
}));
jest.mock('firebase-functions/params', () => ({
  defineSecret: jest.fn((name: string) => ({ name })),
}));
jest.mock('../../api/stripe', () => ({
  stripe: {
    customers: {
      search: (...a: unknown[]) => mockSearch(...a),
      del: (...a: unknown[]) => mockDel(...a),
    },
    subscriptions: { list: (...a: unknown[]) => mockSubs(...a) },
  },
}));

import { logger } from 'firebase-functions';
import {
  ABANDONED_MIN_AGE_MS,
  SWEEP_WINDOW_MS,
  abandonedCheckoutSweep,
  sweepAbandonedCheckoutCustomers,
} from '../../scheduled/abandonedCheckoutSweep';
import { CHECKOUT_SETUP_PURPOSE } from '../../api/cardValidation';
import type { AbandonedCheckoutClient } from '../../api/abandonedCheckoutCustomers';

const NOW = 1_800_000_000_000;
const OLD = Math.floor((NOW - ABANDONED_MIN_AGE_MS) / 1000) - 60;
const RECENT = Math.floor((NOW - ABANDONED_MIN_AGE_MS) / 1000) + 60;
const TAG = { userId: 'u1', purpose: CHECKOUT_SETUP_PURPOSE };

const mockSearch = jest.fn();
const mockDel = jest.fn();
const mockSubs = jest.fn();
const client = {
  customers: {
    search: (...a: unknown[]) => mockSearch(...a),
    del: (...a: unknown[]) => mockDel(...a),
  },
  subscriptions: { list: (...a: unknown[]) => mockSubs(...a) },
} as unknown as AbandonedCheckoutClient;

const customer = (id: string, created = OLD, metadata: object = TAG) => ({ id, created, metadata });
const page = (data: object[], more: object = {}) => ({ data, has_more: false, ...more });
const sweep = () => sweepAbandonedCheckoutCustomers(client, NOW);

beforeEach(() => {
  jest.resetAllMocks();
  mockSearch.mockResolvedValue(page([]));
  mockSubs.mockResolvedValue({ data: [] });
  mockDel.mockResolvedValue({ deleted: true });
});

describe('sweepAbandonedCheckoutCustomers', () => {
  it('deletes a tagged customer over 24 h old that never had a subscription', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_left')]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 0 });
    expect(mockSubs).toHaveBeenCalledWith({ customer: 'cus_left', status: 'all', limit: 1 });
    expect(mockDel).toHaveBeenCalledWith('cus_left');
  });

  it('searches by the purpose tag (ownership is the metadata, not a uid), within the age window', async () => {
    await sweep();
    const { query } = mockSearch.mock.calls[0][0] as { query: string };
    expect(query).toContain(`metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}'`);
    expect(query).toContain(`created<${Math.floor((NOW - ABANDONED_MIN_AGE_MS) / 1000)}`);
    expect(query).toContain(`created>${Math.floor((NOW - SWEEP_WINDOW_MS) / 1000)}`);
  });

  it.each([
    ['no purpose', { userId: 'u1' }],
    ['another purpose', { userId: 'u1', purpose: 'rent_autopay' }],
    ['no operator', { purpose: CHECKOUT_SETUP_PURPOSE }],
    ['no metadata', {}],
  ])('keeps a customer that is not a tagged checkout customer (%s), whatever the search returns', async (_l, metadata) => {
    mockSearch.mockResolvedValue(page([customer('cus_x', OLD, metadata)]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('keeps a customer under 24 h old (a 3-D Secure step may still be under way)', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_new', RECENT)]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it.each(['active', 'trialing', 'canceled', 'incomplete_expired'])(
    'keeps a customer that has a %s subscription (deleting it would cancel or lose its billing)',
    async (status) => {
      mockSearch.mockResolvedValue(page([customer('cus_paid')]));
      mockSubs.mockResolvedValue({ data: [{ id: 'sub_1', status }] });
      await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
      expect(mockDel).not.toHaveBeenCalled();
    },
  );

  it('one failure does not stop the rest; it is counted and logged by id only', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_a'), customer('cus_b')]));
    mockDel.mockImplementation(async (id: string) => {
      if (id === 'cus_a') throw Object.assign(new Error('op@x.com: down'), { type: 'StripeAPIError' });
      return { deleted: true };
    });
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 1 });
    expect(mockDel).toHaveBeenCalledWith('cus_b');
    const logged = JSON.stringify((logger.error as jest.Mock).mock.calls);
    expect(logged).toContain('cus_a');
    expect(logged).not.toContain('op@x.com');
  });

  it('pages through the search', async () => {
    mockSearch
      .mockResolvedValueOnce(page([customer('cus_1')], { has_more: true, next_page: 'p2' }))
      .mockResolvedValueOnce(page([customer('cus_2')]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 2 });
    expect(mockSearch).toHaveBeenLastCalledWith(expect.objectContaining({ page: 'p2' }));
  });

  it('is bounded: stops after its page limit and says the run was truncated', async () => {
    mockSearch.mockImplementation(async () => page([], { has_more: true, next_page: 'again' }));
    await expect(sweep()).resolves.toMatchObject({ truncated: true });
    expect(mockSearch.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('counts a customer Stripe already deleted as done', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_gone')]));
    mockDel.mockRejectedValue(
      Object.assign(new Error('No such customer'), { type: 'StripeInvalidRequestError', statusCode: 404, code: 'resource_missing' }),
    );
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 0 });
  });
});

describe('abandonedCheckoutSweep (the daily job)', () => {
  // The job runs on the real clock: two days old against it.
  const twoDaysOld = () => Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
  it('fails the run after sweeping the rest when a delete failed, so Cloud Scheduler shows it', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_a', twoDaysOld()), customer('cus_b', twoDaysOld())]));
    mockDel.mockImplementation(async (id: string) => {
      if (id === 'cus_a') throw new Error('down');
      return { deleted: true };
    });
    await expect((abandonedCheckoutSweep as unknown as () => Promise<void>)()).rejects.toThrow(
      'abandoned_checkout_sweep.failed',
    );
    expect(mockDel).toHaveBeenCalledWith('cus_b');
  });

  it('succeeds when nothing failed', async () => {
    mockSearch.mockResolvedValue(page([customer('cus_a', twoDaysOld())]));
    await expect((abandonedCheckoutSweep as unknown as () => Promise<void>)()).resolves.toBeUndefined();
    expect(mockDel).toHaveBeenCalledWith('cus_a');
  });
});
