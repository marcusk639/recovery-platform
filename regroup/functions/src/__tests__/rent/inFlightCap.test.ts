/**
 * What counts as the guest's autopay money in flight for the manual-payment
 * cap (rent/inFlightCap.ts, owner decision 2026-12-15, item 6). Records only,
 * with no Stripe call. The callable's refusals are in
 * callable/createPaymentIntentInFlightCap.test.ts.
 */
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

type Doc = Record<string, unknown>;
const mockAttempts: Array<{ id: string; data: Doc }> = [];
const mockPayments: Record<string, Doc> = {};
const mockFail = { attempts: false, payments: false, narrowedQuery: false };
const mockPaymentReads: string[] = [];
/** Each attempts query run, as `field op value` filters joined by ' & '. */
const mockQueries: string[] = [];
type Filter = [string, string, unknown];
function mockQuery(filters: Filter[]) {
  return {
    where: (f: string, op: string, v: unknown) => mockQuery([...filters, [f, op, v]]),
    get: async () => {
      mockQueries.push(filters.map(([f, op, v]) => `${f} ${op} ${String(v)}`).join(' & '));
      if (mockFail.attempts) throw new Error('firestore unavailable');
      if (mockFail.narrowedQuery && filters.length > 1) {
        throw Object.assign(new Error('9 FAILED_PRECONDITION: The query requires an index.'), {
          code: 9,
        });
      }
      const docs = mockAttempts.filter((a) =>
        filters.every(([f, op, v]) =>
          op === 'in' ? (v as unknown[]).includes(a.data[f]) : a.data[f] === v,
        ),
      );
      return { docs: docs.map((a) => ({ id: a.id, ref: {}, data: () => a.data })) };
    },
  };
}
jest.mock('../../api/firestore', () => ({
  rentCollectionAttemptCollection: {
    where: (f: string, op: string, v: unknown) => mockQuery([[f, op, v]]),
  },
  paymentsCollection: {
    doc: (id: string) => ({
      get: async () => {
        mockPaymentReads.push(id);
        if (mockFail.payments) throw new Error('firestore unavailable');
        const d = mockPayments[id];
        return { exists: d !== undefined, get: (k: string) => d?.[k] };
      },
    }),
  },
}));

import { inFlightAutopayCents } from '../../rent/inFlightCap';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-15T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
/** reconciledAt as the webhook writes it: a serverTimestamp, read back as a Timestamp. */
const stamp = (msAgo: number) => ({ toMillis: () => NOW.getTime() - msAgo });
const cents = () => inFlightAutopayCents('guest-1', NOW);

function attempt(id: string, data: Doc) {
  mockAttempts.push({ id, data: { guestId: 'guest-1', createdAt: ago(DAY), ...data } });
}
/** A `charged` autopay attempt the webhook reconciled a day ago. */
const reconciled = (extra: Doc = {}): Doc => ({
  status: 'charged',
  amountCents: 30000,
  paymentIntentId: 'pi_a',
  reconciledAt: stamp(DAY),
  ...extra,
});

beforeEach(() => {
  mockAttempts.length = 0;
  mockPaymentReads.length = 0;
  for (const k of Object.keys(mockPayments)) delete mockPayments[k];
  mockQueries.length = 0;
  mockFail.attempts = false;
  mockFail.payments = false;
  mockFail.narrowedQuery = false;
});

describe('inFlightAutopayCents: what counts', () => {
  it('counts fresh pending, awaiting_confirmation and unreconciled charged attempts', async () => {
    attempt('a1', { status: 'pending', amountCents: 30000 });
    attempt('a2', { status: 'awaiting_confirmation', amountCents: 12500, paymentIntentId: 'pi_b' });
    attempt('a3', { status: 'charged', amountCents: 1000, paymentIntentId: 'pi_c' });
    await expect(cents()).resolves.toBe(43500);
  });

  it('counts a reconciled attempt until its payment is applied, then not', async () => {
    attempt('a1', reconciled());
    mockPayments.pi_a = { amount: 30000, status: 'succeeded' };
    await expect(cents()).resolves.toBe(30000);

    mockPayments.pi_a = { amount: 30000, status: 'succeeded', rentApplied: true };
    await expect(cents()).resolves.toBe(0);
  });

  it('counts an awaiting_confirmation attempt the webhook reconciled until applied', async () => {
    attempt('a1', reconciled({ status: 'awaiting_confirmation' }));
    await expect(cents()).resolves.toBe(30000);
    mockPayments.pi_a = { rentAppliedAmountCents: 30000 };
    await expect(cents()).resolves.toBe(0);
  });

  it('does not count an unreconciled attempt whose payment is already applied', async () => {
    attempt('a1', { status: 'awaiting_confirmation', amountCents: 30000, paymentIntentId: 'pi_a' });
    mockPayments.pi_a = { rentApplied: true };
    await expect(cents()).resolves.toBe(0);
  });

  it('releases without a read an attempt verified as applied, or reconciled before RENT_APPLIED_SINCE', async () => {
    attempt('a1', reconciled({ appliedVerifiedAt: ago(DAY) }));
    attempt(
      'a2',
      reconciled({ reconciledAt: { toMillis: () => Date.parse('2026-10-01T00:00:00Z') } }),
    );
    await expect(cents()).resolves.toBe(0);
    expect(mockPaymentReads).toEqual([]);
  });

  it("does not count failed attempts or another guest's", async () => {
    attempt('a1', { status: 'failed', amountCents: 30000 });
    attempt('a2', { status: 'pending', amountCents: 30000, guestId: 'guest-2' });
    await expect(cents()).resolves.toBe(0);
  });
});

describe('inFlightAutopayCents: a payment the webhook recorded as failed (F1)', () => {
  it('releases an attempt whose payment failed (a returned ACH debit)', async () => {
    attempt('a1', { status: 'awaiting_confirmation', amountCents: 30000, paymentIntentId: 'pi_a' });
    mockPayments.pi_a = { amount: 30000, status: 'failed', failureCode: 'R01' };
    await expect(cents()).resolves.toBe(0);
  });

  it('a failed doc that also has rentApplied is not subtracted twice', async () => {
    attempt('a1', { status: 'awaiting_confirmation', amountCents: 30000, paymentIntentId: 'pi_a' });
    mockPayments.pi_a = { status: 'failed', rentApplied: true };
    await expect(cents()).resolves.toBe(0);
  });

  it('a payment that went on to a paid status holds again until applied', async () => {
    attempt('a1', { status: 'awaiting_confirmation', amountCents: 30000, paymentIntentId: 'pi_a' });
    mockPayments.pi_a = { status: 'succeeded', failureCode: 'R01' };
    await expect(cents()).resolves.toBe(30000);
  });
});

describe('inFlightAutopayCents: released only when Stripe says no money moved (round 4, B)', () => {
  /** The scheduler's stale check (staleAttempts.ts): Stripe's answer, cached on the attempt. */
  const checked = (status: string) => ({ staleCheck: { status, intentId: 'pi_a', at: ago(DAY) } });
  const stale = (extra: Doc) => ({
    status: 'pending',
    amountCents: 30000,
    createdAt: ago(11 * DAY),
    ...extra,
  });

  it('still counts stale unreconciled attempts the scheduler has not checked', async () => {
    attempt('a1', stale({}));
    attempt('a2', { status: 'charged', amountCents: 1000, createdAt: ago(11 * DAY) });
    attempt('a3', { status: 'pending', amountCents: 100, createdAt: undefined });
    await expect(cents()).resolves.toBe(31100);
  });

  it.each(['succeeded', 'processing', 'requires_action', 'requires_capture', 'some_new_status'])(
    'still counts a stale attempt Stripe calls %s, flagged or not: money moved or may have',
    async (status) => {
      attempt('a1', stale({ needsReconciliation: true, ...checked(status) }));
      attempt(
        'a2',
        stale({ needsReconciliation: false, ...checked(status), staleReleasedAt: ago(DAY) }),
      );
      await expect(cents()).resolves.toBe(60000);
    },
  );

  it.each(['canceled', 'requires_payment_method', 'no_payment_intent', 'succeeded_and_applied'])(
    'releases a stale attempt Stripe calls %s, even after a human cleared the flag',
    async (status) => {
      attempt('a1', stale({ needsReconciliation: false, ...checked(status) }));
      attempt('a2', {
        status: 'pending',
        amountCents: 100,
        createdAt: undefined,
        ...checked(status),
      });
      await expect(cents()).resolves.toBe(0);
    },
  );

  it('a flag set at charge time is not a release: past 10 days without the check it still counts', async () => {
    // markRentAttemptFailed flags a timed-out charge at once (needsReconciliation).
    attempt('a1', stale({ needsReconciliation: true }));
    attempt('a2', {
      status: 'pending',
      amountCents: 100,
      createdAt: ago(DAY),
      needsReconciliation: true,
    });
    await expect(cents()).resolves.toBe(30100);
  });

  it('with a PaymentIntent, inside the 10-day window even a no-money-moved check releases nothing', async () => {
    attempt(
      'a1',
      stale({ createdAt: ago(10 * DAY - 60_000), paymentIntentId: 'pi_a', ...checked('canceled') }),
    );
    await expect(cents()).resolves.toBe(30000);
  });

  it('with no PaymentIntent, the check is due after 24h: no_payment_intent then releases (round 5, I3)', async () => {
    attempt('a1', stale({ createdAt: ago(25 * 60 * 60 * 1000), ...checked('no_payment_intent') }));
    attempt('a2', stale({ createdAt: ago(25 * 60 * 60 * 1000) })); // not yet checked: counts
    attempt(
      'a3',
      stale({
        createdAt: ago(23 * 60 * 60 * 1000),
        amountCents: 100,
        ...checked('no_payment_intent'),
      }),
    );
    await expect(cents()).resolves.toBe(30100);
  });

  it('a reconciled, unapplied attempt counts until applied, however old and whatever its flags', async () => {
    // Stripe said succeeded; only payments/{id}.rentApplied lowers the balance.
    attempt(
      'a1',
      reconciled({
        reconciledAt: stamp(30 * DAY),
        rentNotApplied: true,
        needsReconciliation: false,
      }),
    );
    await expect(cents()).resolves.toBe(30000);

    mockPayments.pi_a = { status: 'succeeded', rentApplied: true };
    await expect(cents()).resolves.toBe(0);
  });
});

describe('inFlightAutopayCents: reads only the counted statuses (read cost)', () => {
  it("queries the guest's pending, awaiting and charged attempts only", async () => {
    attempt('a1', { status: 'pending', amountCents: 30000 });
    await expect(cents()).resolves.toBe(30000);
    expect(mockQueries).toEqual([
      'guestId == guest-1 & status in pending,awaiting_confirmation,charged',
    ]);
  });

  it("falls back to all of the guest's attempts if the narrowed query needs an index", async () => {
    mockFail.narrowedQuery = true;
    attempt('a1', { status: 'pending', amountCents: 30000 });
    attempt('a2', { status: 'failed', amountCents: 5000 });
    await expect(cents()).resolves.toBe(30000);
    expect(mockQueries[1]).toBe('guestId == guest-1');
  });
});

describe('inFlightAutopayCents: malformed data and failed reads', () => {
  it.each([
    ['a string', '30000'],
    ['NaN', NaN],
    ['negative', -30000],
    ['missing', undefined],
  ])(
    'a malformed amount (%s) on a counted attempt is Infinity, never a smaller number',
    async (_l, amountCents) => {
      attempt('a1', { status: 'pending', amountCents });
      attempt('a2', { status: 'pending', amountCents: 100 });
      await expect(cents()).resolves.toBe(Infinity);
    },
  );

  it('throws when the attempts cannot be read', async () => {
    mockFail.attempts = true;
    await expect(cents()).rejects.toThrow('firestore unavailable');
  });

  it.each([
    ['a reconciled attempt', reconciled()],
    [
      'a fresh unreconciled attempt',
      { status: 'awaiting_confirmation', amountCents: 30000, paymentIntentId: 'pi_a' },
    ],
  ])("throws when %s's payment cannot be read", async (_l, data) => {
    attempt('a1', data);
    mockFail.payments = true;
    await expect(cents()).rejects.toThrow();
  });
});
