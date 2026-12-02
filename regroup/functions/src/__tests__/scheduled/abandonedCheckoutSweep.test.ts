// Owner decision on #352 (L2, "Yes, before launch"): a daily job deletes the
// Stripe customers abandoned 3-D Secure steps left (the operator's email and
// card, no subscription) for operators who never check out again or delete
// their account. Only a tagged checkout customer over 24 h old that never had
// a subscription of any status is deleted.

jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
const mockScheduleOptions: unknown[] = [];
jest.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (opts: unknown, handler: unknown) => {
    mockScheduleOptions.push(opts);
    return handler;
  },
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
  PAGES_PER_DAY,
  SWEEP_WINDOW_MS,
  abandonedCheckoutSweep,
  sweepAbandonedCheckoutCustomers,
} from '../../scheduled/abandonedCheckoutSweep';
import { CHECKOUT_SETUP_PURPOSE } from '../../api/cardValidation';
import type { AbandonedCheckoutClient } from '../../api/abandonedCheckoutCustomers';
import { SETUP_AUTHENTICATION_WINDOW_MS } from '../../api/checkoutCardSetup';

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

// Stripe as a fake: the customers it holds, returned to the search whose
// created range covers them (the job searches one day at a time).
let mockHeld: Array<{ id: string; created: number; metadata: object }> = [];
const inRange = (query: string, created: number): boolean => {
  const from = Number(/created>=(\d+)/.exec(query)?.[1]);
  const to = Number(/created<(\d+)/.exec(query)?.[1]);
  return created >= from && created < to;
};
const hold = (...customers: Array<{ id: string; created: number; metadata: object }>) => {
  mockHeld = customers;
};
const days = () => Math.ceil((SWEEP_WINDOW_MS - ABANDONED_MIN_AGE_MS) / (24 * 60 * 60 * 1000));

beforeEach(() => {
  jest.resetAllMocks();
  mockHeld = [];
  mockSearch.mockImplementation(async ({ query }: { query: string }) =>
    page(mockHeld.filter((c) => inRange(query, c.created))),
  );
  mockSubs.mockResolvedValue({ data: [] });
  mockDel.mockResolvedValue({ deleted: true });
});

describe('sweepAbandonedCheckoutCustomers', () => {
  it('deletes a tagged customer over 24 h old that never had a subscription, logging its ids', async () => {
    hold(customer('cus_left'));
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 0 });
    expect(mockSubs).toHaveBeenCalledWith({ customer: 'cus_left', status: 'all', limit: 1 });
    expect(mockDel).toHaveBeenCalledWith('cus_left');
    // Irreversible: the deletion is on record (ids only).
    expect(logger.info).toHaveBeenCalledWith('abandoned_checkout_sweep.deleted', {
      customerId: 'cus_left',
      userId: 'u1',
    });
  });

  it('searches by the purpose tag (ownership is the metadata, not a uid), a day at a time over the window', async () => {
    await sweep();
    const queries = mockSearch.mock.calls.map((c) => (c[0] as { query: string }).query);
    expect(queries).toHaveLength(days());
    for (const q of queries) expect(q).toContain(`metadata['purpose']:'${CHECKOUT_SETUP_PURPOSE}'`);
    expect(queries[0]).toContain(`created>=${Math.floor((NOW - SWEEP_WINDOW_MS) / 1000)}`);
    expect(queries[queries.length - 1]).toContain(`created<${Math.floor((NOW - ABANDONED_MIN_AGE_MS) / 1000)}`);
  });

  it.each([
    ['no purpose', { userId: 'u1' }],
    ['another purpose', { userId: 'u1', purpose: 'rent_autopay' }],
    ['no operator', { purpose: CHECKOUT_SETUP_PURPOSE }],
    ['no metadata', {}],
  ])('keeps a customer that is not a tagged checkout customer (%s), whatever the search returns', async (_l, metadata) => {
    mockSearch.mockResolvedValueOnce(page([customer('cus_x', OLD, metadata)]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('keeps a customer under 24 h old (a 3-D Secure step may still be under way), whatever the search returns', async () => {
    mockSearch.mockResolvedValueOnce(page([customer('cus_new', RECENT)]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('keeps a customer exactly 24 h old', async () => {
    mockSearch.mockResolvedValueOnce(page([customer('cus_edge', Math.floor((NOW - ABANDONED_MIN_AGE_MS) / 1000))]));
    await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
  });

  it.each(['active', 'trialing', 'canceled', 'incomplete_expired'])(
    'keeps a customer that has a %s subscription (deleting it would cancel or lose its billing)',
    async (status) => {
      hold(customer('cus_paid'));
      mockSubs.mockResolvedValue({ data: [{ id: 'sub_1', status }] });
      await expect(sweep()).resolves.toMatchObject({ deleted: 0, kept: 1 });
      expect(mockDel).not.toHaveBeenCalled();
    },
  );

  it('one failure does not stop the rest; it is counted and logged by id only', async () => {
    hold(customer('cus_a'), customer('cus_b'));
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

  it('a failed subscription check is a failure too, and the rest go on', async () => {
    hold(customer('cus_a'), customer('cus_b'));
    mockSubs.mockImplementation(async ({ customer: id }: { customer: string }) => {
      if (id === 'cus_a') throw new Error('down');
      return { data: [] };
    });
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 1 });
    expect(mockDel.mock.calls).toEqual([['cus_b']]);
  });

  it("a failed day's search is counted, and the other days are still swept", async () => {
    const old = customer('cus_old', Math.floor((NOW - SWEEP_WINDOW_MS) / 1000) + 60);
    hold(old, customer('cus_late'));
    mockSearch.mockImplementation(async ({ query }: { query: string }) => {
      if (inRange(query, old.created)) throw new Error('search down');
      return page(mockHeld.filter((c) => inRange(query, c.created)));
    });
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 1 });
    expect(mockDel.mock.calls).toEqual([['cus_late']]);
  });

  it('pages through a day', async () => {
    mockSearch.mockImplementation(async ({ query, page: next }: { query: string; page?: string }) => {
      if (!inRange(query, OLD)) return page([]);
      return next ? page([customer('cus_2')]) : page([customer('cus_1')], { has_more: true, next_page: 'p2' });
    });
    await expect(sweep()).resolves.toMatchObject({ deleted: 2 });
    expect(mockSearch).toHaveBeenCalledWith(expect.objectContaining({ page: 'p2' }));
  });

  it("is bounded: a day stops after its page budget, is logged truncated, and the other days still run", async () => {
    mockSearch.mockImplementation(async ({ query }: { query: string }) =>
      inRange(query, OLD) ? page([], { has_more: true, next_page: 'again' }) : page([]),
    );
    await expect(sweep()).resolves.toMatchObject({ truncatedDays: 1 });
    // 5 pages (500 customers) for the busy day, one search for each other day.
    expect(PAGES_PER_DAY).toBe(5);
    expect(mockSearch).toHaveBeenCalledTimes(days() - 1 + 5);
    expect(logger.warn).toHaveBeenCalledWith('abandoned_checkout_sweep.day_truncated', expect.anything());
  });

  it('reaches a customer on every day of the window (no cursor needed between runs)', async () => {
    const dayS = 24 * 60 * 60;
    const start = Math.floor((NOW - SWEEP_WINDOW_MS) / 1000);
    hold(...Array.from({ length: days() }, (_v, i) => customer(`cus_d${i}`, start + i * dayS + 10)));
    await expect(sweep()).resolves.toMatchObject({ deleted: days() });
  });

  it('sweeps a customer on a day boundary, and one a second before it, exactly once each', async () => {
    const boundary = Math.floor((NOW - SWEEP_WINDOW_MS) / 1000) + 3 * 24 * 60 * 60;
    hold(customer('cus_on', boundary), customer('cus_before', boundary - 1));
    await expect(sweep()).resolves.toMatchObject({ deleted: 2 });
    expect(mockDel.mock.calls).toEqual([['cus_before'], ['cus_on']]);
  });

  it('counts a customer Stripe already deleted as done', async () => {
    hold(customer('cus_gone'));
    mockDel.mockRejectedValue(
      Object.assign(new Error('No such customer'), { type: 'StripeInvalidRequestError', statusCode: 404, code: 'resource_missing' }),
    );
    await expect(sweep()).resolves.toMatchObject({ deleted: 1, failed: 0 });
  });

  it('waits far longer than a second checkout call may use a SetupIntent (no race with a subscribe)', () => {
    expect(ABANDONED_MIN_AGE_MS).toBeGreaterThanOrEqual(2 * SETUP_AUTHENTICATION_WINDOW_MS);
  });
});

describe('abandonedCheckoutSweep (the daily job)', () => {
  // The job runs on the real clock: two days old against it.
  const twoDaysOld = () => Math.floor(Date.now() / 1000) - 2 * 24 * 60 * 60;
  it('fails the run after sweeping the rest when a delete failed, so Cloud Scheduler shows it', async () => {
    hold(customer('cus_a', twoDaysOld()), customer('cus_b', twoDaysOld()));
    mockDel.mockImplementation(async (id: string) => {
      if (id === 'cus_a') throw new Error('down');
      return { deleted: true };
    });
    await expect((abandonedCheckoutSweep as unknown as () => Promise<void>)()).rejects.toThrow(
      'abandoned_checkout_sweep.failed',
    );
    expect(mockDel).toHaveBeenCalledWith('cus_b');
  });

  it('fails the run when a day ran out of pages, so customers kept out of reach are seen', async () => {
    mockSearch.mockImplementation(async ({ query }: { query: string }) =>
      inRange(query, twoDaysOld()) ? page([], { has_more: true, next_page: 'again' }) : page([]),
    );
    await expect((abandonedCheckoutSweep as unknown as () => Promise<void>)()).rejects.toThrow(
      'abandoned_checkout_sweep.truncated',
    );
  });

  it('succeeds when nothing failed', async () => {
    hold(customer('cus_a', twoDaysOld()));
    await expect((abandonedCheckoutSweep as unknown as () => Promise<void>)()).resolves.toBeUndefined();
    expect(mockDel).toHaveBeenCalledWith('cus_a');
  });

  it('is scheduled daily with the Stripe secret bound and a long timeout', () => {
    expect(mockScheduleOptions).toContainEqual(
      expect.objectContaining({
        schedule: '30 4 * * *',
        timeoutSeconds: 540,
        secrets: [expect.objectContaining({ name: 'STRIPE_SECRET_KEY' })],
      }),
    );
  });
});
