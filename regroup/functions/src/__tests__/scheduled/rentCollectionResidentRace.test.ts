/**
 * Autopay re-reads the guest's open resident-payment records AFTER it records
 * its attempt and BEFORE it asks Stripe to charge (item 6 review, fix 1b).
 * createPaymentIntent writes its record before its cap reads the attempts
 * (callable/createPaymentIntentRecordFirst.test.ts), so whichever side writes
 * second sees the other: a resident's payment started during the run is never
 * charged over. A record the holds pass already decided keeps its existing
 * treatment (held, or canceled before the charge).
 */

import { runRentCollection } from '../../scheduled/scheduledRentCollection';
import { FakeRentAttemptStore, fakeGuestDoc } from './helpers/fakeRentAttemptStore';

const mockCreatePaymentIntent = jest.fn();
const mockRetrieve = jest.fn();
const attemptStore = new FakeRentAttemptStore();
const residentStore = new FakeRentAttemptStore();
const mockPayments = new Map<string, Record<string, unknown>>();
/** Runs once, when the job records its attempt: a resident's write landing then. */
const mockHooks: { onAttemptCreate?: () => void; failGuestRead?: boolean } = {};

jest.mock('../../api/firestore', () => ({
  guestCollection: { where: jest.fn().mockReturnThis(), get: jest.fn() },
  rentCollectionAttemptCollection: {
    doc: (id?: string) => {
      const ref = attemptStore.doc(id);
      return {
        ...ref,
        create: async (data: Record<string, unknown>) => {
          await ref.create(data);
          const hook = mockHooks.onAttemptCreate;
          mockHooks.onAttemptCreate = undefined;
          hook?.();
        },
      };
    },
    where: (f: string, op: string, v: unknown) => attemptStore.where(f, op, v),
  },
  residentPaymentCollection: {
    doc: (id?: string) => residentStore.doc(id),
    where: (f: string, op: string, v: unknown) => {
      if (mockHooks.failGuestRead && f === 'guestId') throw new Error('firestore unavailable');
      return residentStore.where(f, op, v);
    },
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
      search: jest.fn(),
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

/** A resident's payment record as createPaymentIntent writes it first. */
const residentRecord = (id: string, extra: Record<string, unknown> = {}) =>
  residentStore.docs.set(id, {
    source: 'resident',
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 20000,
    open: true,
    needsReconciliation: false,
    createdAt: new Date(NOW.getTime() - (extra.paymentIntentId ? HOUR : 0)).toISOString(),
    ...extra,
  });
const onlyAttempt = () => [...attemptStore.docs.values()][0];

beforeEach(() => {
  jest.clearAllMocks();
  attemptStore.reset();
  residentStore.reset();
  mockPayments.clear();
  mockHooks.onAttemptCreate = undefined;
  mockHooks.failGuestRead = false;
  process.env.STRIPE_SECRET_KEY = 'sk_test_mock';
  mockCreatePaymentIntent.mockResolvedValue({ id: 'pi_auto', status: 'succeeded' });
  guestCollection.get.mockResolvedValue({
    empty: false,
    size: 1,
    docs: [fakeGuestDoc('guest-1', 50000)],
  });
  jest.useFakeTimers();
  jest.setSystemTime(NOW);
});

afterEach(() => jest.useRealTimers());

describe('autopay sees a resident payment started during the run', () => {
  it('a record written after the holds were read: no charge, and the attempt is closed as skipped', async () => {
    // The resident's createPaymentIntent writes its record while the job runs.
    mockHooks.onAttemptCreate = () => residentRecord('rp_new');

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(onlyAttempt()).toMatchObject({
      status: 'failed',
      skippedReason: 'resident_payment_started',
      needsReconciliation: false,
    });
  });

  it('a failed re-read is not a go-ahead: no charge, the attempt closed as skipped', async () => {
    mockHooks.failGuestRead = true;

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(onlyAttempt()).toMatchObject({
      status: 'failed',
      skippedReason: 'resident_payment_started',
    });
  });

  it('a record the holds pass already held keeps its treatment: the rest is charged', async () => {
    residentRecord('rp_seen', { paymentIntentId: 'pi_res' });
    mockRetrieve.mockResolvedValue({ id: 'pi_res', status: 'processing', amount: 20000 });

    await runRentCollection();

    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
    expect(mockCreatePaymentIntent.mock.calls[0][0].amount).toBe(30000);
  });

  it('a closed record (the resident was refused) does not stop the charge', async () => {
    mockHooks.onAttemptCreate = () =>
      residentRecord('rp_refused', { open: false, closedReason: 'refused_before_create' });

    await runRentCollection();

    expect(mockCreatePaymentIntent).toHaveBeenCalledTimes(1);
  });

  it('a seen record freed and re-created by another request (new writeId, larger amount) is new: no charge', async () => {
    // Held at 20000 by the holds pass (a create may be in flight)...
    residentRecord('rp_same', { writeId: 'w1' });
    // ...then refused and freed, and the same key re-created for the whole balance.
    mockHooks.onAttemptCreate = () => {
      residentStore.docs.delete('rp_same');
      residentRecord('rp_same', { writeId: 'w2', amountCents: 50000 });
    };

    await runRentCollection();

    expect(mockCreatePaymentIntent).not.toHaveBeenCalled();
    expect(onlyAttempt()).toMatchObject({
      status: 'failed',
      skippedReason: 'resident_payment_started',
    });
  });
});
