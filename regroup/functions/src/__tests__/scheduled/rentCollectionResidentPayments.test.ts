/**
 * Owner decision 2026-12-12 (F4, resident in-flight hold): while a resident's
 * own payment may have moved money and isn't applied to rentOwed, autopay
 * subtracts it. It holds on what Stripe says, not on the record existing, so
 * an abandoned payment sheet does not block autopay.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { STALE_IN_FLIGHT_MS } from '../../scheduled/rentAttempts';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockRetrieve = jest.fn();
const mockSearch = jest.fn();
const mockCancel = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const residentStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();

jest.mock('../../api/firestore', () => ({
  // The no_payment_intent close is a transaction (round 5, I1).
  ratsFirestore: require('./helpers/fakeApiFirestore').fakeRatsFirestore(),
  guestCollection: { where: jest.fn().mockReturnThis(), get: jest.fn() },
  rentCollectionAttemptCollection: {
    doc: (id?: string) => attemptStore.doc(id),
    where: (f: string, op: string, v: unknown) => attemptStore.where(f, op, v),
  },
  residentPaymentCollection: {
    doc: (id?: string) => residentStore.doc(id),
    where: (f: string, op: string, v: unknown) => residentStore.where(f, op, v),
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
      cancel: mockCancel,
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
const NOW = new Date('2026-12-12T10:00:00.000Z');

/** A resident's payment record, `ageMs` old, as createPaymentIntent writes it. */
const seedResident = (ageMs: number, extra: Record<string, unknown> = {}) => {
  // Ids shaped as residentPaymentId makes them (rp_ + 40 hex).
  const id = `rp_${String(residentStore.docs.size).padStart(40, '0')}`;
  residentStore.docs.set(id, {
    source: 'resident',
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 50000,
    open: true,
    needsReconciliation: false,
    paymentIntentId: 'pi_res',
    createdAt: new Date(NOW.getTime() - ageMs).toISOString(),
    ...extra,
  });
  return id;
};
const intentIs = (status: string) => mockRetrieve.mockResolvedValue({ id: 'pi_res', status });
const record = (id: string) => residentStore.docs.get(id);

beforeEach(() => {
  jest.clearAllMocks();
  attemptStore.reset();
  residentStore.reset();
  mockPayments.clear();
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_auto', status: 'succeeded' });
  mockCancel.mockResolvedValue({ id: 'pi_res', status: 'canceled' });
  guestCollection.get.mockResolvedValue({
    empty: false,
    size: 1,
    docs: [fakeGuestDoc('guest-1', 50000)],
  });
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

const charged = async () => (await runRentCollection()).attemptedCount === 1;

describe("autopay holds a resident's own payment while it may move money", () => {
  it('holds a processing payment (ACH settling)', async () => {
    seedResident(HOUR);
    intentIs('processing');
    expect(await charged()).toBe(false);
    expect(mockRetrieve).toHaveBeenCalledWith('pi_res');
  });

  it('holds a succeeded payment not yet applied to rentOwed', async () => {
    seedResident(HOUR);
    intentIs('succeeded');
    mockPayments.set('pi_res', { status: 'succeeded' });
    expect(await charged()).toBe(false);
  });

  it('releases a succeeded payment once applied, and closes its record', async () => {
    const id = seedResident(HOUR);
    intentIs('succeeded');
    mockPayments.set('pi_res', { rentApplied: true, rentAppliedAmountCents: 50000 });
    expect(await charged()).toBe(true);
    expect(record(id)).toMatchObject({ open: false });
  });

  it('holds while Stripe cannot say (fail safe)', async () => {
    seedResident(HOUR);
    mockRetrieve.mockRejectedValue(new Error('stripe unavailable'));
    expect(await charged()).toBe(false);
  });

  it('holds a payment mid-authentication (requires_action) for a day', async () => {
    seedResident(HOUR);
    intentIs('requires_action');
    expect(await charged()).toBe(false);
  });

  it.each([
    ['an unpaid payment sheet (requires_payment_method)', 'requires_payment_method', HOUR],
    ['an unconfirmed payment (requires_confirmation)', 'requires_confirmation', HOUR],
    ['an abandoned authentication (requires_action after a day)', 'requires_action', 25 * HOUR],
  ])('does not hold %s, but cancels it before autopay charges, so it can never be paid too', async (_l, status, age) => {
    const id = seedResident(age);
    intentIs(status);
    mockCancel.mockImplementation(async () => {
      expect(mockCreatePaymentIntent).not.toHaveBeenCalled(); // cancelled BEFORE the charge
      return { id: 'pi_res', status: 'canceled' };
    });

    expect(await charged()).toBe(true);
    expect(mockCancel).toHaveBeenCalledWith('pi_res');
    expect(record(id)).toMatchObject({ open: true }); // closed when the next run sees it canceled
  });

  it('does not charge when that cancel fails (the resident may have just paid)', async () => {
    seedResident(HOUR);
    intentIs('requires_payment_method');
    mockCancel.mockRejectedValue(new Error('payment_intent_unexpected_state'));

    await runRentCollection();

    // attemptedCount counts every due guest, skipped ones too; nothing is created.
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  it('holds the amount Stripe has, not the amount first recorded', async () => {
    seedResident(HOUR, { amountCents: 10000 });
    mockRetrieve.mockResolvedValue({ id: 'pi_res', status: 'processing', amount: 30000 });

    await runRentCollection();

    expect(mockCreatePaymentIntent.mock.calls.map((c) => c[0].amount)).toEqual([20000]);
  });

  it('prefers a PaymentIntent that may have moved money over a canceled one', async () => {
    seedResident(2 * HOUR, { paymentIntentId: undefined });
    mockSearch.mockResolvedValue({
      data: [
        { id: 'pi_old', status: 'canceled' },
        { id: 'pi_live', status: 'processing' },
      ],
    });
    expect(await charged()).toBe(false);
  });

  it('closes a canceled payment without holding it', async () => {
    const id = seedResident(HOUR);
    intentIs('canceled');
    expect(await charged()).toBe(true);
    expect(record(id)).toMatchObject({ open: false });
  });

  it('cancels an unpaid payment left open past the staleness cutoff, then closes it', async () => {
    const id = seedResident(STALE_IN_FLIGHT_MS + HOUR);
    intentIs('requires_payment_method');
    expect(await charged()).toBe(true);
    expect(mockCancel).toHaveBeenCalledWith('pi_res');
    expect(record(id)).toMatchObject({ open: false });
  });

  it('keeps holding an abandoned payment whose stale cancel fails', async () => {
    const id = seedResident(STALE_IN_FLIGHT_MS + HOUR);
    intentIs('requires_action');
    mockCancel.mockRejectedValue(new Error('payment_intent_unexpected_state'));
    expect(await charged()).toBe(false);
    expect(record(id)).toMatchObject({ open: true, needsReconciliation: true });
  });

  it('keeps holding, and flags, a payment held past the staleness cutoff', async () => {
    const id = seedResident(STALE_IN_FLIGHT_MS + HOUR);
    intentIs('processing');
    expect(await charged()).toBe(false);
    expect(record(id)).toMatchObject({ needsReconciliation: true, open: true });
  });

  describe('a record whose PaymentIntent id was never written', () => {
    it('holds while the create may still be in progress', async () => {
      seedResident(5 * 60 * 1000, { paymentIntentId: undefined });
      expect(await charged()).toBe(false);
      expect(mockSearch).not.toHaveBeenCalled();
    });

    it('finds it by metadata and holds what Stripe says', async () => {
      const id = seedResident(2 * HOUR, { paymentIntentId: undefined });
      mockSearch.mockResolvedValue({ data: [{ id: 'pi_found', status: 'processing' }] });
      expect(await charged()).toBe(false);
      expect(mockSearch).toHaveBeenCalledWith(
        expect.objectContaining({ query: `metadata["residentPaymentId"]:"${id}"` }),
      );
      expect(record(id)).toMatchObject({ paymentIntentId: 'pi_found' });
    });

    it('closes it, unheld, when Stripe has none (the create never took effect)', async () => {
      const id = seedResident(2 * HOUR, { paymentIntentId: undefined });
      mockSearch.mockResolvedValue({ data: [] });
      expect(await charged()).toBe(true);
      expect(record(id)).toMatchObject({ open: false });
    });

    it('holds when the lookup errors', async () => {
      seedResident(2 * HOUR, { paymentIntentId: undefined });
      mockSearch.mockRejectedValue(new Error('search unavailable'));
      expect(await charged()).toBe(false);
    });
  });

  it('does not read closed records', async () => {
    seedResident(HOUR, { open: false });
    expect(await charged()).toBe(true);
    expect(mockRetrieve).not.toHaveBeenCalled();
  });
});
