/**
 * Stuck `charged` attempts are escalated for every guest, not only the run's
 * autopay candidates (item 6 follow-up, lead 2026-12-15).
 *
 * The manual-payment cap (rent/inFlightCap.ts) counts an old `charged`
 * attempt until the scheduler has flagged it, but the per-guest charged read
 * (chargedAttempts.ts) visits only guests with autopay on and rent owed. A
 * guest who turned autopay off was never flagged, so the cap blocked them
 * indefinitely. Who gets charged is unchanged.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { inFlightAutopayCents } from '../../rent/inFlightCap';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockRetrieve = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();
const mockFailingPayments = new Set<string>();

jest.mock('../../api/firestore', () => ({
  residentPaymentCollection: require('./helpers/fakeApiFirestore').fakeEmptyCollection(),
  guestCollection: { where: jest.fn().mockReturnThis(), get: jest.fn() },
  rentCollectionAttemptCollection: {
    doc: (id?: string) => attemptStore.doc(id),
    where: (f: string, op: string, v: unknown) => attemptStore.where(f, op, v),
  },
  paymentsCollection: require('./helpers/fakeApiFirestore').fakePaymentsCollection(
    () => mockPayments,
    () => mockFailingPayments,
  ),
  houseCollection: require('./helpers/fakeApiFirestore').fakeActiveHouseCollection(),
}));

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    paymentIntents: { create: mockCreatePaymentIntent, retrieve: mockRetrieve, search: jest.fn() },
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

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-15T10:00:00.000Z');
const iso = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();
const stamp = (msAgo: number) => ({ toMillis: () => NOW.getTime() - msAgo });

/** guest-2 has autopay off, so the run selects only guest-1 (or no one). */
const selectGuests = (...docs: unknown[]) =>
  guestCollection.get.mockResolvedValue({ empty: docs.length === 0, size: docs.length, docs });

/** A stuck autopay charge of guest-2's, never applied. */
const seedStuck = (extra: Record<string, unknown>) =>
  attemptStore.seedAttempt({
    guestId: 'guest-2',
    houseId: 'house-1',
    amountCents: 30000,
    status: 'charged',
    paymentIntentId: 'pi_2',
    needsReconciliation: false,
    ...extra,
  });

beforeEach(() => {
  jest.clearAllMocks();
  attemptStore.reset();
  mockPayments.clear();
  mockFailingPayments.clear();
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_new', status: 'succeeded' });
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

describe("an autopay-off guest's stuck charged attempt is escalated; the cap releases it only if no money moved", () => {
  it.each([
    ['no one is selected', () => selectGuests(), 'canceled', 0],
    [
      'another guest is selected',
      () => selectGuests(fakeGuestDoc('guest-1', 50000)),
      'canceled',
      0,
    ],
    // Money may have moved: flagged for a human, still counted by the cap (round 4, B).
    ['no one is selected', () => selectGuests(), 'processing', 30000],
    ['no one is selected', () => selectGuests(), 'succeeded', 30000],
  ])(
    'unreconciled past 10 days (%s): Stripe says %s, flagged; the cap then counts %i',
    async (_l, select, status, after) => {
      select();
      const id = seedStuck({ createdAt: iso(11 * DAY) });
      mockRetrieve.mockResolvedValue({ id: 'pi_2', status });
      await expect(inFlightAutopayCents('guest-2', NOW)).resolves.toBe(30000);

      await runRentCollection();

      expect(attemptStore.docs.get(id)).toMatchObject({
        needsReconciliation: true,
        staleCheck: expect.objectContaining({ status }),
      });
      await expect(inFlightAutopayCents('guest-2', NOW)).resolves.toBe(after);
    },
  );

  it('reconciled, unapplied past 3 days: flagged rentNotApplied, and still counted until applied', async () => {
    selectGuests();
    const id = seedStuck({ createdAt: iso(5 * DAY), reconciledAt: stamp(4 * DAY) });
    mockPayments.set('pi_2', { stripePaymentIntentId: 'pi_2', amount: 30000, status: 'succeeded' });
    await expect(inFlightAutopayCents('guest-2', NOW)).resolves.toBe(30000);

    await runRentCollection();

    expect(attemptStore.docs.get(id)).toMatchObject({
      needsReconciliation: true,
      rentNotApplied: true,
    });
    await expect(inFlightAutopayCents('guest-2', NOW)).resolves.toBe(30000);
  });

  it('a reconciled attempt whose payment is applied is verified, not flagged', async () => {
    selectGuests();
    const id = seedStuck({ createdAt: iso(5 * DAY), reconciledAt: stamp(4 * DAY) });
    mockPayments.set('pi_2', { status: 'succeeded', rentApplied: true });

    await runRentCollection();

    expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: false });
    expect(attemptStore.docs.get(id)?.appliedVerifiedAt).toEqual(NOW.toISOString());
  });

  it('charges no one it did not charge before, and leaves fresh or out-of-window attempts alone', async () => {
    selectGuests();
    const fresh = seedStuck({ createdAt: iso(2 * DAY) });
    const old = seedStuck({ createdAt: iso(31 * DAY) });

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(mockRetrieve).not.toHaveBeenCalled();
    expect(attemptStore.docs.get(fresh)?.needsReconciliation).toBe(false);
    expect(attemptStore.docs.get(old)?.needsReconciliation).toBe(false);
  });

  it("does not check a selected guest's attempts twice", async () => {
    // Owes exactly what is held, so nothing is due.
    selectGuests(fakeGuestDoc('guest-2', 30000));
    seedStuck({ createdAt: iso(11 * DAY) });
    mockRetrieve.mockResolvedValue({ id: 'pi_2', status: 'processing' });

    await runRentCollection();

    expect(mockRetrieve).toHaveBeenCalledTimes(1);
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  it('runs after the charges, outside the window between the holds and a charge', async () => {
    selectGuests(fakeGuestDoc('guest-1', 50000));
    seedStuck({ createdAt: iso(11 * DAY) });
    mockRetrieve.mockResolvedValue({ id: 'pi_2', status: 'processing' });

    await runRentCollection();

    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockRetrieve).toHaveBeenCalledTimes(1);
    expect(mockCreatePaymentIntent.mock.invocationCallOrder[0]).toBeLessThan(
      mockRetrieve.mock.invocationCallOrder[0],
    );
  });
});
