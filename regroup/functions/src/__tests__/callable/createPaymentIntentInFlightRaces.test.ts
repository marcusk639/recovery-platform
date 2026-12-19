/**
 * createPaymentIntent's in-flight autopay cap (rent/inFlightCap.ts) under a
 * webhook commit landing between its reads, and on a same-key replay.
 *
 * Reads race: the payment_intent.succeeded webhook lowers rentOwed and sets
 * payments/{id}.rentApplied in one transaction. The cap reads the in-flight
 * attempts first and the balance after, so a commit landing between any two
 * reads can only block a payment, never widen the cap.
 *
 * Replay: a same-key request whose resident-payment record already exists for
 * this guest, house and amount (created within a day, inside Stripe's
 * idempotency window) goes on to the replay path (RENT-012) unblocked, even
 * when autopay began after the first request.
 */

jest.mock('firebase-functions/v2/https', () => {
  const actual = jest.requireActual('firebase-functions/v2/https');
  return {
    ...actual,
    onCall: (_o: any, handler?: Function) => ({ run: typeof _o === 'function' ? _o : handler }),
  };
});
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
jest.mock('firebase-functions/params', () => ({
  defineSecret: jest.fn((name: string) => ({ name })),
}));
jest.mock('../../api/firestore', () => require('./helpers/inFlightCapStore').apiFirestore());
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(() => require('./helpers/inFlightCapStore').adminFirestore(), {
    FieldValue: { delete: jest.fn() },
  }),
  app: jest.fn(() => ({})),
  initializeApp: jest.fn(),
}));
const mockCreate = jest.fn();
const mockRetrieve = jest.fn();
jest.mock('../../util/stripe', () => ({
  createStripeClient: jest.fn(() => ({
    paymentIntents: { create: mockCreate, retrieve: mockRetrieve },
  })),
  mapStripeError: jest.fn((e: unknown) => e),
}));
// The real record module runs against the store (rent/startResidentPayment.ts reads it).
jest.mock('../../util/houseRoleStore', () => ({
  ...jest.requireActual('../../util/houseRoleStore'),
  readRoleTier: jest.fn(() => Promise.resolve(null)),
}));

import { createPaymentIntent } from '../../callable/payments';
import { residentPaymentId } from '../../rent/residentPayments';
import * as fake from './helpers/inFlightCapStore';

const HOUR = 60 * 60 * 1000;
const KEY = 'guest-1-house-1-2026-12-15-25000';

const run = (data: Record<string, unknown> = {}) =>
  (createPaymentIntent as any).run({
    auth: { uid: 'resident-uid', token: {} },
    data: { amount: 50000, houseId: 'house-1', guestId: 'guest-1', ...data },
  });

beforeEach(() => {
  jest.clearAllMocks();
  fake.reset();
  mockCreate.mockImplementation(async () => fake.stripeIntent(false));
});

describe('a webhook commit between the reads can only block', () => {
  /** Autopay's 30000 settles: the webhook lowers rentOwed and applies the payment. */
  const commit = () => {
    fake.store['guests/guest-1'] = { ...fake.store['guests/guest-1'], rentOwed: 20000 };
    fake.store['payments/pi_auto'] = { status: 'succeeded', rentApplied: true };
  };

  beforeEach(() => {
    fake.attempt('a1', {
      status: 'awaiting_confirmation',
      amountCents: 30000,
      paymentIntentId: 'pi_auto',
    });
    fake.store['payments/pi_auto'] = { status: 'processing' };
  });

  it('committed after the callable read the balance: the cap uses the balance read after the attempts', async () => {
    // The callable saw 50000 owed; the cap then finds the payment applied.
    fake.beforeRead.set('payments/pi_auto', commit);

    await expect(run()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: 'This payment is more than the $200.00 owed. Please enter a smaller amount.',
    });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(fake.reads.lastIndexOf('guests/guest-1')).toBeGreaterThan(
      fake.reads.indexOf('payments/pi_auto'),
    );

    fake.attempts.length = 0;
    await expect(run({ amount: 20000 })).resolves.toEqual({ clientSecret: 'pi_new_secret' });
  });

  it('committed after the attempts were read: counted twice, so it refuses', async () => {
    fake.afterRead.set('payments/pi_auto', commit);

    await expect(run({ amount: 100 })).rejects.toMatchObject({
      code: 'failed-precondition',
      message:
        'An autopay payment of $300.00 is still processing. Nothing more can be paid until it clears.',
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('a same-key replay is not refused by the in-flight cap', () => {
  // The resident paid 25000 of 50000 this morning (applied: 25000 left), and
  // autopay has since started charging the other 25000. Their second tap
  // replays this morning's key.
  const record = (extra: Record<string, unknown> = {}) => {
    fake.store[`resident-payment-records/${residentPaymentId(KEY)}`] = {
      guestId: 'guest-1',
      houseId: 'house-1',
      amountCents: 25000,
      open: true,
      paymentIntentId: 'pi_new',
      createdAt: fake.ago(3 * HOUR),
      ...extra,
    };
  };

  beforeEach(() => {
    fake.store['guests/guest-1'] = { ...fake.store['guests/guest-1'], rentOwed: 25000 };
    fake.attempt('a1', { status: 'pending', amountCents: 25000 });
    mockCreate.mockImplementation(async () => fake.stripeIntent(true));
  });

  it('returns alreadyPaid when the replayed intent has succeeded', async () => {
    record();
    mockRetrieve.mockResolvedValue({ id: 'pi_new', status: 'succeeded' });

    await expect(run({ amount: 25000, idempotencyKey: KEY })).resolves.toEqual({
      alreadyPaid: true,
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][1]).toEqual({ idempotencyKey: KEY });
  });

  it('returns the same client secret when the replayed intent is still unpaid', async () => {
    record();
    mockRetrieve.mockResolvedValue({ id: 'pi_new', status: 'requires_payment_method' });

    await expect(run({ amount: 25000, idempotencyKey: KEY })).resolves.toEqual({
      clientSecret: 'pi_new_secret',
    });
  });

  it.each<[string, () => void]>([
    ['no record exists', () => undefined],
    ['the record is for another amount', () => record({ amountCents: 20000 })],
    ['the record is another guest’s', () => record({ guestId: 'guest-2' })],
    ['the record is more than a day old', () => record({ createdAt: fake.ago(25 * HOUR) })],
    // The first create may never have reached Stripe: a "replay" would create anew.
    ['the record has no PaymentIntent id', () => record({ paymentIntentId: undefined })],
    [
      'the record cannot be read',
      () => {
        record();
        fake.failing.add('resident-payment-records');
      },
    ],
  ])('the cap still applies when %s', async (_l, setup) => {
    setup();

    await expect(run({ amount: 25000, idempotencyKey: KEY })).rejects.toMatchObject({
      code: 'failed-precondition',
      message:
        'An autopay payment of $250.00 is still processing. Nothing more can be paid until it clears.',
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });
});
