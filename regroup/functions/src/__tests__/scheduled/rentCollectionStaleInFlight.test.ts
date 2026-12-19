/**
 * Owner decision 2026-12-12 (F4 follow-ups):
 * 1. Holds are decided before the balance they are subtracted from is read,
 *    so a webhook commit (rentApplied + the rentOwed decrement, one
 *    transaction) between the two reads can only undercharge.
 * 2. A stale pending / awaiting_confirmation attempt is never released by age
 *    alone: Stripe is asked. No money moved (canceled, requires_payment_method,
 *    or no PaymentIntent for the attempt) releases; anything else, or no
 *    answer, keeps holding. Either way the attempt is flagged.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { STALE_IN_FLIGHT_MS } from '../../scheduled/rentAttempts';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockRetrieve = jest.fn();
const mockSearch = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();

jest.mock('../../api/firestore', () => ({
  // No resident payments in flight (residentPaymentHolds.ts).
  residentPaymentCollection: require('./helpers/fakeApiFirestore').fakeEmptyCollection(),
  guestCollection: { where: jest.fn().mockReturnThis(), get: jest.fn() },
  rentCollectionAttemptCollection: {
    doc: (id?: string) => attemptStore.doc(id),
    where: (f: string, op: string, v: unknown) => attemptStore.where(f, op, v),
  },
  paymentsCollection: require('./helpers/fakeApiFirestore').fakePaymentsCollection(
    () => mockPayments,
  ),
  houseCollection: require('./helpers/fakeApiFirestore').fakeActiveHouseCollection(),
}));

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    paymentIntents: {
      create: mockCreatePaymentIntent,
      retrieve: mockRetrieve,
      search: mockSearch,
      // An empty search is confirmed by a list (round 6); empty here.
      list: jest.fn().mockResolvedValue({ data: [], has_more: false }),
    },
    paymentMethods: { retrieve: jest.fn() },
  })),
);

jest.mock('../../config', () => ({
  STRIPE_SECRET_KEY: { name: 'STRIPE_SECRET_KEY' },
  LEGACY_RENT_FEE_HOUSE_IDS: [],
  RENT_FEE: {
    achFlatCents: 200,
    achRate: 0,
    achCapCents: 300,
    cardPlatformRate: 0.0075,
    legacyRate: 0.02,
  },
}));

const { guestCollection } = require('../../api/firestore');

const NOW = new Date('2026-12-12T10:00:00.000Z');
const snapshotOf = (rentOwed: number | null) =>
  rentOwed === null
    ? { empty: true, size: 0, docs: [] }
    : { empty: false, size: 1, docs: [fakeGuestDoc('guest-1', rentOwed)] };

const seedStale = (extra: Record<string, unknown>) =>
  attemptStore.seedAttempt({
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 50000,
    stripeCustomerId: 'cus_guest-1', // the customer charged (round 6)
    needsReconciliation: false,
    createdAt: new Date(NOW.getTime() - STALE_IN_FLIGHT_MS - 60_000).toISOString(),
    ...extra,
  });

beforeEach(() => {
  jest.clearAllMocks();
  attemptStore.reset();
  mockPayments.clear();
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_new', status: 'succeeded' });
  guestCollection.get.mockResolvedValue(snapshotOf(50000));
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

describe('read order: holds are decided before the balance is read', () => {
  it('a webhook commit between the selection read and the holds read does not cause a second charge', async () => {
    // The webhook stamped the attempt but its decrement transaction had not
    // committed. It commits (balance 0, rentApplied) right after the job's
    // first balance read.
    attemptStore.seedAttempt({
      guestId: 'guest-1',
      houseId: 'house-1',
      amountCents: 50000,
      status: 'charged',
      paymentIntentId: 'pi_1',
      reconciledAt: { toMillis: () => NOW.getTime() - 60_000 },
      createdAt: new Date(NOW.getTime() - 60_000).toISOString(),
    });
    guestCollection.get.mockImplementation(async () => {
      if (guestCollection.get.mock.calls.length === 1) {
        mockPayments.set('pi_1', { rentApplied: true, rentAppliedAmountCents: 50000 });
        return snapshotOf(50000);
      }
      return snapshotOf(null); // rentOwed is now 0: no longer selected
    });

    const summary = await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(summary.attemptedCount).toBe(0);
  });

  it('charges from the balance read after the holds', async () => {
    guestCollection.get
      .mockResolvedValueOnce(snapshotOf(50000))
      .mockResolvedValueOnce(snapshotOf(30000));

    await runRentCollection();

    expect(mockCreatePaymentIntent.mock.calls.map((c) => c[0].amount)).toEqual([30000]);
  });
});

describe('a stale pending / awaiting_confirmation attempt asks Stripe', () => {
  it.each(['succeeded', 'processing', 'requires_action'])(
    'keeps holding and flags it when its PaymentIntent is %s',
    async (status) => {
      const id = seedStale({ status: 'awaiting_confirmation', paymentIntentId: 'pi_ach' });
      mockRetrieve.mockResolvedValue({ id: 'pi_ach', status });

      const summary = await runRentCollection();

      expect(mockRetrieve).toHaveBeenCalledWith('pi_ach');
      expect(summary.attemptedCount).toBe(0);
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
    },
  );

  it.each(['canceled', 'requires_payment_method'])(
    'releases it, flagged, when its PaymentIntent is %s',
    async (status) => {
      const id = seedStale({ status: 'awaiting_confirmation', paymentIntentId: 'pi_ach' });
      mockRetrieve.mockResolvedValue({ id: 'pi_ach', status });

      expect((await runRentCollection()).attemptedCount).toBe(1);
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
    },
  );

  it.each(['awaiting_confirmation', 'charged'])(
    'releases a stale %s attempt Stripe calls succeeded once its payment has rentApplied',
    async (status) => {
      // The webhook's attempt stamp failed quietly, but its decrement committed.
      const id = seedStale({ status, paymentIntentId: 'pi_paid' });
      mockRetrieve.mockResolvedValue({ id: 'pi_paid', status: 'succeeded' });
      mockPayments.set('pi_paid', { rentApplied: true, rentAppliedAmountCents: 50000 });

      expect((await runRentCollection()).attemptedCount).toBe(1);
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });

      // Cleared by a human: released, so it is not flagged again.
      attemptStore.docs.set(id, { ...attemptStore.docs.get(id), needsReconciliation: false });
      await runRentCollection();
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: false });
    },
  );

  it('keeps holding and flags it when Stripe errors', async () => {
    const id = seedStale({ status: 'awaiting_confirmation', paymentIntentId: 'pi_ach' });
    mockRetrieve.mockRejectedValue(new Error('stripe unavailable'));

    const summary = await runRentCollection();

    expect(summary).toMatchObject({ attemptedCount: 0, failureCount: 0 });
    expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
  });

  describe('a pending attempt with no PaymentIntent id is looked up by its metadata', () => {
    it('keeps holding when Stripe has a PaymentIntent for it that took money', async () => {
      const id = seedStale({ status: 'pending', needsReconciliation: true });
      mockSearch.mockResolvedValue({ data: [{ id: 'pi_found', status: 'succeeded' }] });

      expect((await runRentCollection()).attemptedCount).toBe(0);
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({ query: `metadata["rentAttemptId"]:"${id}"` }),
      );
    });

    it('releases it, flagged, when Stripe has no PaymentIntent for it (no money moved)', async () => {
      const id = seedStale({ status: 'pending' });
      mockSearch.mockResolvedValue({ data: [] });

      expect((await runRentCollection()).attemptedCount).toBe(1);
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
    });

    it('releases it when the only PaymentIntent found moved no money', async () => {
      seedStale({ status: 'pending' });
      mockSearch.mockResolvedValue({
        data: [{ id: 'pi_declined', status: 'requires_payment_method' }],
      });

      expect((await runRentCollection()).attemptedCount).toBe(1);
    });

    it('keeps holding and flags it when the lookup errors', async () => {
      const id = seedStale({ status: 'pending' });
      mockSearch.mockRejectedValue(new Error('search unavailable'));

      expect((await runRentCollection()).attemptedCount).toBe(0);
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
    });
  });

  it('a fresh in-flight attempt holds without asking Stripe', async () => {
    attemptStore.seedAttempt({
      guestId: 'guest-1',
      amountCents: 50000,
      status: 'pending',
      createdAt: new Date(NOW.getTime() - 60_000).toISOString(),
    });

    expect((await runRentCollection()).attemptedCount).toBe(0);
    expect(mockRetrieve).not.toHaveBeenCalled();
    expect(mockSearch).not.toHaveBeenCalled();
  });
});
