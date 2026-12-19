/**
 * The payment_intent.succeeded webhook stamps the attempt's reconciledAt
 * (step 1b) BEFORE the transaction that lowers rentOwed and sets
 * payments/{paymentIntentId}.rentApplied. If that transaction fails, Stripe
 * retries later; a run in between must not see a reconciled attempt as
 * settled and charge the still-unreduced balance again. A reconciled attempt
 * holds its amount until its payment has rentApplied.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();
const mockFailingPayments = new Set<string>();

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
    () => mockFailingPayments,
  ),
  houseCollection: require('./helpers/fakeApiFirestore').fakeActiveHouseCollection(),
}));

jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    paymentIntents: { create: mockCreatePaymentIntent, retrieve: jest.fn() },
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

const { guestCollection, paymentsCollection } = require('../../api/firestore');

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-12-12T10:00:00.000Z');
/** A Firestore Timestamp, as the webhook's serverTimestamp() stores it. */
const stamp = (ms: number) => ({ toMillis: () => ms });

const seedGuest = (rentOwed = 50000) =>
  guestCollection.get.mockResolvedValue({ empty: false, size: 1, docs: [fakeGuestDoc('guest-1', rentOwed)] });

/** An attempt the webhook has stamped `reconciledAt`, `ageMs` ago. */
const seedReconciled = (ageMs: number, extra: Record<string, unknown> = {}) =>
  attemptStore.seedAttempt({
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 50000,
    status: 'charged',
    paymentIntentId: 'pi_1',
    needsReconciliation: false,
    reconciledAt: stamp(NOW.getTime() - ageMs),
    createdAt: new Date(NOW.getTime() - ageMs).toISOString(),
    ...extra,
  });

/** payments/pi_1 as step 1 writes it, before the decrement transaction. */
const paymentRecordedNotApplied = () =>
  mockPayments.set('pi_1', { stripePaymentIntentId: 'pi_1', amount: 50000, status: 'succeeded' });
const paymentApplied = () =>
  mockPayments.set('pi_1', {
    stripePaymentIntentId: 'pi_1',
    amount: 50000,
    status: 'succeeded',
    rentApplied: true,
    rentAppliedAmountCents: 50000,
  });

describe('rent collection: a reconciled attempt holds until its payment has rentApplied', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    attemptStore.reset();
    mockPayments.clear();
    mockFailingPayments.clear();
    process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
    mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_2', status: 'succeeded' });
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
    seedGuest();
  });

  afterEach(() => jest.useRealTimers());

  it('holds the amount while the decrement has not committed (no rentApplied)', async () => {
    seedReconciled(DAY);
    paymentRecordedNotApplied();

    const summary = await runRentCollection();

    expect(summary).toMatchObject({ matchedCount: 1, attemptedCount: 0, failureCount: 0 });
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  it('holds an attempt the job left awaiting_confirmation after the webhook stamped it', async () => {
    seedReconciled(DAY, { status: 'awaiting_confirmation' });
    paymentRecordedNotApplied();

    expect((await runRentCollection()).attemptedCount).toBe(0);
  });

  it('charges normally once the payment has rentApplied', async () => {
    seedReconciled(DAY);
    paymentApplied();

    expect((await runRentCollection()).attemptedCount).toBe(1);
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
  });

  it('holds while the payments read fails (fail safe)', async () => {
    seedReconciled(DAY);
    paymentApplied();
    mockFailingPayments.add('pi_1');

    const summary = await runRentCollection();

    expect(summary).toMatchObject({ attemptedCount: 0, failureCount: 0 });
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  it('holds when the payment record is missing', async () => {
    seedReconciled(DAY);

    expect((await runRentCollection()).attemptedCount).toBe(0);
  });

  it('flags a payment still not applied past the webhook retry window, and keeps holding it after the check window', async () => {
    const id = seedReconciled(4 * DAY);
    paymentRecordedNotApplied();

    expect((await runRentCollection()).attemptedCount).toBe(0);
    expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true, rentNotApplied: true });

    // Well past the check window: flagged, so it is still checked and held.
    jest.setSystemTime(new Date(NOW.getTime() + 30 * DAY));
    expect((await runRentCollection()).attemptedCount).toBe(0);

    // Applied at last (a human or a late retry): released, and the marker cleared.
    paymentApplied();
    expect((await runRentCollection()).attemptedCount).toBe(1);
    expect(attemptStore.docs.get(id)).toMatchObject({ rentNotApplied: false });
  });

  it('does not flag within the retry window', async () => {
    const id = seedReconciled(DAY);
    paymentRecordedNotApplied();

    await runRentCollection();

    expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: false });
  });

  it('re-flags a held attempt when a webhook redelivery or a human clears the flag', async () => {
    const id = seedReconciled(4 * DAY, { needsReconciliation: false, rentNotApplied: true });
    paymentRecordedNotApplied();

    expect((await runRentCollection()).attemptedCount).toBe(0);
    expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true });
  });

  it('checks an old attempt never verified as applied, and holds it if the payment is not applied', async () => {
    const id = seedReconciled(40 * DAY);
    paymentRecordedNotApplied();

    expect((await runRentCollection()).attemptedCount).toBe(0);
    expect(attemptStore.docs.get(id)).toMatchObject({ needsReconciliation: true, rentNotApplied: true });
  });

  it('reads a payment once: an attempt verified as applied is not read again (bounded reads)', async () => {
    const id = seedReconciled(DAY);
    paymentApplied();

    expect((await runRentCollection()).attemptedCount).toBe(1);
    expect(attemptStore.docs.get(id)).toMatchObject({ appliedVerifiedAt: NOW.toISOString() });
    expect(paymentsCollection.doc).toHaveBeenCalledTimes(1);

    jest.setSystemTime(new Date(NOW.getTime() + 30 * DAY));
    await runRentCollection();
    expect(paymentsCollection.doc).toHaveBeenCalledTimes(1);
  });

  it('a legacy attempt reconciled before rentApplied existed (2026-10-07) does not block', async () => {
    seedReconciled(0, { reconciledAt: stamp(Date.parse('2026-10-06T12:00:00.000Z')), rentNotApplied: true });

    expect((await runRentCollection()).attemptedCount).toBe(1);
    expect(paymentsCollection.doc).not.toHaveBeenCalled();
  });
});
