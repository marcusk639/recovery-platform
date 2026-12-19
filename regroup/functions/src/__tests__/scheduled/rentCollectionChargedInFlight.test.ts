/**
 * A card autopay that Stripe reports `succeeded` at once is recorded `charged`
 * by the job, but `rentOwed` drops only when the payment_intent.succeeded
 * webhook lands (and stamps the attempt's reconciledAt). Until then the
 * charge must keep holding its amount, or the next run (a new day's
 * idempotency key) charges the same balance again. It is never released by
 * age alone: once stale, Stripe is asked what happened to the PaymentIntent.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { STALE_IN_FLIGHT_MS } from '../../scheduled/rentAttempts';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockRetrievePaymentIntent = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const mockAppliedPayments = new Map<string, Record<string, unknown>>();

jest.mock('../../api/firestore', () => ({
  // No resident payments in flight (residentPaymentHolds.ts).
  residentPaymentCollection: require('./helpers/fakeApiFirestore').fakeEmptyCollection(),
  guestCollection: { where: jest.fn().mockReturnThis(), get: jest.fn() },
  rentCollectionAttemptCollection: {
    doc: (id?: string) => attemptStore.doc(id),
    where: (f: string, op: string, v: unknown) => attemptStore.where(f, op, v),
  },
  // Settled payments: payment_intent.succeeded's transaction sets rentApplied.
  paymentsCollection: require('./helpers/fakeApiFirestore').fakePaymentsCollection(
    () => mockAppliedPayments,
  ),
  houseCollection: require('./helpers/fakeApiFirestore').fakeActiveHouseCollection(),
}));

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    paymentIntents: { create: mockCreatePaymentIntent, retrieve: mockRetrievePaymentIntent },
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

const seedGuest = (rentOwed = 50000) => {
  guestCollection.get.mockResolvedValue({
    empty: false,
    size: 1,
    docs: [fakeGuestDoc('guest-1', rentOwed)],
  });
};
const attempts = () => [...attemptStore.docs.values()];
/** A Firestore Timestamp, as serverTimestamp() stores it. */
const stamp = () => ({ toMillis: () => Date.now() });
/**
 * What payment_intent.succeeded writes (webhooks/stripeWebhook.ts): the
 * attempt's reconciledAt, then rentApplied on payments/{paymentIntentId}.
 */
const webhookReconciles = () => {
  for (const [id, data] of attemptStore.docs) {
    attemptStore.docs.set(id, {
      ...data,
      status: 'charged',
      needsReconciliation: false,
      reconciledAt: stamp(),
    });
    mockAppliedPayments.set(data.paymentIntentId as string, { rentApplied: true, rentAppliedAmountCents: data.amountCents });
  }
};

describe('rent collection: a synchronously succeeded card charge stays in flight until reconciled', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    attemptStore.reset();
    mockAppliedPayments.clear();
    process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
    mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_card', status: 'succeeded' });
    jest.useFakeTimers();
  });

  afterEach(() => jest.useRealTimers());

  it('does not charge again the next day while the webhook has not landed', async () => {
    seedGuest();
    jest.setSystemTime(new Date('2026-11-10T10:00:00.000Z'));
    await runRentCollection();
    expect(attempts()).toEqual([expect.objectContaining({ status: 'charged' })]);

    // The balance is unreduced: rentOwed drops only when the webhook lands.
    jest.setSystemTime(new Date('2026-11-11T10:00:00.000Z'));
    const second = await runRentCollection();

    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(second).toMatchObject({ matchedCount: 1, attemptedCount: 0, failureCount: 0 });
    expect(attempts()).toHaveLength(1);
  });

  it('a second run the same day charges nothing, fails nothing and flags nothing', async () => {
    seedGuest();
    jest.setSystemTime(new Date('2026-11-10T10:00:00.000Z'));
    await runRentCollection();
    jest.setSystemTime(new Date('2026-11-10T16:00:00.000Z'));

    // Reusing the day's key with a new rentAttemptId would make Stripe refuse
    // it (idempotency parameters) and leave a pending attempt behind.
    const second = await runRentCollection();

    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(second).toMatchObject({ attemptedCount: 0, failureCount: 0 });
    expect(attempts()).toHaveLength(1);
    expect(attempts().some((a) => a.needsReconciliation === true)).toBe(false);
  });

  it('charges normally once the webhook has reconciled the charge', async () => {
    seedGuest();
    jest.setSystemTime(new Date('2026-11-10T10:00:00.000Z'));
    await runRentCollection();
    webhookReconciles();

    // Next month's rent, after the first payment was applied.
    seedGuest(50000);
    jest.setSystemTime(new Date('2026-12-10T10:00:00.000Z'));
    const next = await runRentCollection();

    expect(next.attemptedCount).toBe(1);
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(2);
  });

  it('an attempt the webhook already confirmed holds nothing, whatever status the job wrote after it', async () => {
    attemptStore.seedAttempt({
      guestId: 'guest-1',
      houseId: 'house-1',
      amountCents: 50000,
      status: 'awaiting_confirmation',
      paymentIntentId: 'pi_confirmed',
      reconciledAt: stamp(),
      createdAt: new Date().toISOString(),
    });
    mockAppliedPayments.set('pi_confirmed', { rentApplied: true, rentAppliedAmountCents: 50000 });
    seedGuest();

    const summary = await runRentCollection();

    expect(summary.attemptedCount).toBe(1);
  });

  describe('a stale unreconciled charge asks Stripe, and is never released by age alone', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const seedStaleCharge = (ageMs = STALE_IN_FLIGHT_MS + 60_000) =>
      attemptStore.seedAttempt({
        guestId: 'guest-1',
        houseId: 'house-1',
        amountCents: 50000,
        status: 'charged',
        paymentIntentId: 'pi_old',
        needsReconciliation: false,
        createdAt: new Date(Date.now() - ageMs).toISOString(),
      });

    beforeEach(() => {
      jest.setSystemTime(new Date('2026-11-30T10:00:00.000Z'));
      seedGuest();
    });

    it.each(['succeeded', 'processing'])(
      'keeps blocking and flags it when the PaymentIntent is %s',
      async (status) => {
        const id = seedStaleCharge();
        mockRetrievePaymentIntent.mockResolvedValue({ id: 'pi_old', status });

        const summary = await runRentCollection();

        expect(mockRetrievePaymentIntent).toHaveBeenCalledWith('pi_old');
        expect(summary.attemptedCount).toBe(0);
        expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
        expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true, status: 'charged' });
      },
    );

    it.each(['canceled', 'requires_payment_method'])(
      'releases it, flagged, when the PaymentIntent is %s (no money moved)',
      async (status) => {
        const id = seedStaleCharge();
        mockRetrievePaymentIntent.mockResolvedValue({ id: 'pi_old', status });

        const summary = await runRentCollection();

        expect(summary.attemptedCount).toBe(1);
        expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
      },
    );

    it('keeps blocking, flagged, when Stripe cannot say', async () => {
      const id = seedStaleCharge();
      mockRetrievePaymentIntent.mockRejectedValue(new Error('stripe unavailable'));

      const summary = await runRentCollection();

      expect(summary).toMatchObject({ attemptedCount: 0, failureCount: 0 });
      expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
      expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
    });

    it('still blocks a charge older than any look-back window', async () => {
      seedStaleCharge(60 * DAY);
      mockRetrievePaymentIntent.mockResolvedValue({ id: 'pi_old', status: 'succeeded' });

      const summary = await runRentCollection();

      expect(summary.attemptedCount).toBe(0);
      expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    });

    it("asks Stripe once a final answer is known, and doesn't ask again", async () => {
      seedStaleCharge();
      mockRetrievePaymentIntent.mockResolvedValue({ id: 'pi_old', status: 'succeeded' });

      await runRentCollection();
      jest.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
      const next = await runRentCollection();

      expect(next.attemptedCount).toBe(0);
      expect(mockRetrievePaymentIntent).toHaveBeenCalledTimes(1);
    });

    it('a fresh unreconciled charge blocks without asking Stripe', async () => {
      seedStaleCharge(DAY);

      const summary = await runRentCollection();

      expect(summary.attemptedCount).toBe(0);
      expect(mockRetrievePaymentIntent).not.toHaveBeenCalled();
    });
  });
});
