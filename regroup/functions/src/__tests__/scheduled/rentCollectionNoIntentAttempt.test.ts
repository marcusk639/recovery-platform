/**
 * An autopay attempt with no PaymentIntent id (the create threw an unknown
 * error, or the job stopped before the create returned) is asked about at
 * Stripe by metadata once it is 24 hours old, not after 10 days (round 5,
 * I3). Nothing found means no money moved: `staleCheck` `no_payment_intent`
 * releases it for autopay and for the manual-payment cap. A PaymentIntent
 * found is decided by its status, as before. A younger one holds, unasked.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { inFlightAutopayCents } from '../../rent/inFlightCap';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockRetrieve = jest.fn();
const mockSearch = jest.fn();
const mockList = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();

jest.mock('../../api/firestore', () => ({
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
      list: mockList,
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

const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-15T10:00:00.000Z');
const select = (selected: boolean) =>
  guestCollection.get.mockResolvedValue(
    selected
      ? { empty: false, size: 1, docs: [fakeGuestDoc('guest-1', 50000)] }
      : { empty: true, size: 0, docs: [] },
  );
/** The job's pending attempt, `ageMs` old, whose create never returned a PaymentIntent. */
const seedNoIntent = (ageMs: number, extra: Record<string, unknown> = {}) =>
  attemptStore.seedAttempt({
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 50000,
    status: 'pending',
    needsReconciliation: true, // markRentAttemptFailed: an unknown error
    failureReason: 'socket hang up',
    stripeCustomerId: 'cus_guest-1', // the customer the job charged
    createdAt: new Date(NOW.getTime() - ageMs).toISOString(),
    ...extra,
  });
const cap = () => inFlightAutopayCents('guest-1', NOW);

beforeEach(() => {
  jest.clearAllMocks();
  attemptStore.reset();
  mockPayments.clear();
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_new', status: 'succeeded' });
  mockSearch.mockResolvedValue({ data: [] });
  mockList.mockResolvedValue({ data: [], has_more: false });
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

describe('an id-less autopay attempt is resolved on the next daily run', () => {
  it('25h old and Stripe has none: released for the cap, with no_payment_intent recorded', async () => {
    select(false);
    const id = seedNoIntent(25 * HOUR);
    await expect(cap()).resolves.toBe(50000);

    await runRentCollection();

    expect(mockSearch).toHaveBeenCalledTimes(1);
    expect(mockSearch.mock.calls[0][0].query).toBe(`metadata["rentAttemptId"]:"${id}"`);
    // Confirmed by a list (read-after-write consistent), not by Search alone (round 6).
    expect(mockList).toHaveBeenCalledWith(
      expect.objectContaining({ customer: 'cus_guest-1', created: { gte: expect.any(Number) } }),
    );
    expect(attemptStore.docs.get(id)).toMatchObject({
      staleCheck: expect.objectContaining({ status: 'no_payment_intent' }),
    });
    await expect(cap()).resolves.toBe(0);
  });

  it('25h old and Stripe has none: autopay charges the guest again', async () => {
    select(true);
    seedNoIntent(25 * HOUR);

    await runRentCollection();

    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockCreatePaymentIntent.mock.calls[0][0].amount).toBe(50000);
    // The new attempt records the customer it charged, for this check next time.
    expect(attemptStore.docs.get(attemptStore.mintedIds[0])).toMatchObject({
      stripeCustomerId: 'cus_guest-1',
    });
  });

  it('25h old and Stripe has one: decided by its status (processing holds)', async () => {
    select(true);
    const id = seedNoIntent(25 * HOUR);
    mockSearch.mockResolvedValue({ data: [{ id: 'pi_found', status: 'processing' }] });

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(attemptStore.docs.get(id)).toMatchObject({
      staleCheck: expect.objectContaining({ status: 'processing', intentId: 'pi_found' }),
    });
    await expect(cap()).resolves.toBe(50000);
  });

  it('2h old: still held and counted, and Stripe is not asked', async () => {
    select(true);
    seedNoIntent(2 * HOUR);

    await runRentCollection();

    expect(mockSearch).not.toHaveBeenCalled();
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    await expect(cap()).resolves.toBe(50000);
  });

  it('an attempt with a PaymentIntent id is not asked about until 10 days', async () => {
    select(true);
    seedNoIntent(25 * HOUR, { status: 'awaiting_confirmation', paymentIntentId: 'pi_auto' });

    await runRentCollection();

    expect(mockRetrieve).not.toHaveBeenCalled();
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    await expect(cap()).resolves.toBe(50000);
  });

  it('search empty but the list finds the PaymentIntent (processing): held and counted', async () => {
    select(true);
    const id = seedNoIntent(25 * HOUR);
    mockList.mockResolvedValue({
      data: [{ id: 'pi_listed', status: 'processing', metadata: { rentAttemptId: id } }],
      has_more: false,
    });

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(attemptStore.docs.get(id)).toMatchObject({
      staleCheck: expect.objectContaining({ status: 'processing', intentId: 'pi_listed' }),
    });
    await expect(cap()).resolves.toBe(50000);
  });

  it.each<[string, () => void, Record<string, unknown>]>([
    ['the list errors', () => mockList.mockRejectedValue(new Error('stripe down')), {}],
    ['the list is incomplete', () => mockList.mockResolvedValue({ data: [], has_more: true }), {}],
    ['the customer is unknown', () => undefined, { stripeCustomerId: undefined }],
  ])(
    'search empty and %s: not cached, held and counted, asked again next run',
    async (_l, setup, extra) => {
      select(true);
      const id = seedNoIntent(25 * HOUR, extra);
      setup();

      await runRentCollection();

      expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
      expect(attemptStore.docs.get(id)).not.toHaveProperty('staleCheck');
      await expect(cap()).resolves.toBe(50000);
    },
  );
});
