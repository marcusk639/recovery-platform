/**
 * The daily job closes a resident record that has no PaymentIntent once
 * Stripe has none for it (`no_payment_intent`). Round 5 (I1): it closes in a
 * transaction that requires the record to be still open, still without a
 * PaymentIntent and still the write the holds pass read. If the close fails
 * or loses that check, the guest is held for the run: no autopay charge. The
 * resident's write-back (round 4, A) is also a transaction that reads `open`,
 * so whichever commits first, the other side sees it.
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { markResidentPaymentCreated } from '../../rent/residentPayments';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockSearch = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const residentStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();

jest.mock('../../api/firestore', () => ({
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
      retrieve: jest.fn(),
      search: mockSearch,
      cancel: jest.fn(),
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
const ID = `rp_${'a'.repeat(40)}`;
const record = () => residentStore.docs.get(ID);

beforeEach(() => {
  jest.clearAllMocks();
  attemptStore.reset();
  residentStore.reset();
  mockPayments.clear();
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_auto', status: 'succeeded' });
  mockSearch.mockResolvedValue({ data: [] }); // Stripe has no PaymentIntent for the record
  guestCollection.get.mockResolvedValue({
    empty: false,
    size: 1,
    docs: [fakeGuestDoc('guest-1', 50000)],
  });
  // A resident's record, 2 hours old, whose create never returned a PaymentIntent.
  residentStore.docs.set(ID, {
    source: 'resident',
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 20000,
    open: true,
    needsReconciliation: false,
    writeId: 'w1',
    createdAt: new Date(NOW.getTime() - 2 * HOUR).toISOString(),
  });
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

describe('closing a resident record Stripe has no PaymentIntent for', () => {
  it('closes an untouched record and charges as usual', async () => {
    await runRentCollection();

    expect(record()).toMatchObject({ open: false, closedReason: 'no_payment_intent' });
    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockCreatePaymentIntent.mock.calls[0][0].amount).toBe(50000);
  });

  it('Way A: a close write that fails holds the guest for the run (no charge), record still open', async () => {
    residentStore.failUpdate = true;

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(record()).toMatchObject({ open: true });
  });

  it("Way B: the resident's write-back commits before the close: not closed, the guest held", async () => {
    // The re-tap reused the record and wrote its PaymentIntent back while Stripe's search lagged.
    mockSearch.mockImplementation(async () => {
      residentStore.docs.set(ID, { ...record(), paymentIntentId: 'pi_res' });
      return { data: [] };
    });

    await runRentCollection();

    expect(record()).toMatchObject({ open: true, paymentIntentId: 'pi_res' });
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  it('a record rewritten by another request since it was read is not closed', async () => {
    mockSearch.mockImplementation(async () => {
      residentStore.docs.set(ID, { ...record(), writeId: 'w2' });
      return { data: [] };
    });

    await runRentCollection();

    expect(record()).toMatchObject({ open: true, writeId: 'w2' });
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  it('a record freed (deleted) between the snapshot and the close: not re-created, the guest held', async () => {
    // The resident's refusal freed it (round 4, D) while Stripe was searched.
    mockSearch.mockImplementation(async () => {
      residentStore.docs.delete(ID);
      return { data: [] };
    });

    await runRentCollection();

    expect(record()).toBeUndefined();
    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
  });

  // The close committing first is safe with or without the close's own check:
  // this pins the other side, the resident's write-back gate (round 4, A).
  // Way B and the freed case above are the ones that fail with a plain close.
  it("the close commits first: the resident's write-back then finds it closed (and the callable cancels)", async () => {
    await runRentCollection();

    await expect(
      markResidentPaymentCreated(ID, { id: 'pi_late', status: 'requires_payment_method' }),
    ).resolves.toBe('closed');
    expect(record()).not.toHaveProperty('paymentIntentId');
  });
});
