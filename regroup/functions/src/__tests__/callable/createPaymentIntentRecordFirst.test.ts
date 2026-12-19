/**
 * createPaymentIntent writes the resident's payment record BEFORE the
 * in-flight cap reads the autopay attempts and the balance (item 6 review,
 * fix 1a). The scheduler writes its attempt before re-reading the resident's
 * records (rentCollectionResidentRace.test.ts), so whichever side writes
 * second reads the other's record: a manual payment and an autopay charge
 * can't both go through for the same balance.
 *
 * A record the cap refused is closed, and a closed record is never reopened
 * or replayed (fix 5): a later same-key request starts under a successor key.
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
jest.mock('../../util/houseRoleStore', () => ({
  ...jest.requireActual('../../util/houseRoleStore'),
  readRoleTier: jest.fn(() => Promise.resolve(null)),
}));

import { createPaymentIntent } from '../../callable/payments';
import { residentPaymentId } from '../../rent/residentPayments';
import * as fake from './helpers/inFlightCapStore';

const HOUR = 60 * 60 * 1000;
const KEY = 'guest-1-house-1-2026-12-15-20000';
const ATTEMPTS_QUERY =
  'rent-collection-attempts?guestId==guest-1&statusinpending,awaiting_confirmation,charged';
const record = (key: string) => fake.store[`resident-payment-records/${residentPaymentId(key)}`];
const seedRecord = (key: string, data: Record<string, unknown>) => {
  fake.store[`resident-payment-records/${residentPaymentId(key)}`] = {
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 20000,
    createdAt: fake.ago(HOUR),
    ...data,
  };
};

const run = (data: Record<string, unknown> = {}) =>
  (createPaymentIntent as any).run({
    auth: { uid: 'resident-uid', token: {} },
    data: { amount: 20000, houseId: 'house-1', guestId: 'guest-1', idempotencyKey: KEY, ...data },
  });
const refusal = async () =>
  (await run().then(
    () => {
      throw new Error('expected a refusal');
    },
    (e: unknown) => e,
  )) as { code: string; message: string; details?: unknown };

beforeEach(() => {
  jest.clearAllMocks();
  fake.reset();
  mockCreate.mockImplementation(async () => fake.stripeIntent(false));
});

describe('the record is written before the cap reads (fix 1a)', () => {
  it('creates the record before reading the attempts or the balance', async () => {
    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });

    const created = fake.reads.indexOf(`create resident-payment-records/${residentPaymentId(KEY)}`);
    expect(created).toBeGreaterThan(-1);
    expect(created).toBeLessThan(fake.reads.indexOf(ATTEMPTS_QUERY));
    expect(created).toBeLessThan(fake.reads.lastIndexOf('guests/guest-1'));
  });

  it('sees an autopay attempt recorded after its record was written, and frees its record', async () => {
    // The scheduler records its attempt between this request's write and its reads.
    fake.beforeRead.set(ATTEMPTS_QUERY, () =>
      fake.attempt('a1', { status: 'pending', amountCents: 50000 }),
    );

    expect((await refusal()).code).toBe('failed-precondition');
    expect(mockCreate).not.toHaveBeenCalled();
    // Never at Stripe, so the slot is freed rather than closed (round 4, D).
    expect(record(KEY)).toBeUndefined();
  });

  it('frees its record when the cap cannot read either', async () => {
    fake.failing.add('rent-collection-attempts');

    expect((await refusal()).code).toBe('unavailable');
    expect(record(KEY)).toBeUndefined();
  });

  it('never closes an open record another request made', async () => {
    // A first tap's create is still in flight: its record has no PaymentIntent yet.
    seedRecord(KEY, { open: true });
    fake.attempt('a1', { status: 'pending', amountCents: 50000 });

    expect((await refusal()).code).toBe('failed-precondition');
    expect(record(KEY)).toMatchObject({ open: true });
  });

  it('a refusal frees the key: the same key later starts afresh with it, not as a replay', async () => {
    fake.attempt('a1', { status: 'pending', amountCents: 50000 });
    expect((await refusal()).code).toBe('failed-precondition');

    fake.attempts.length = 0; // autopay cleared
    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });

    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][1]).toEqual({ idempotencyKey: KEY });
    expect(mockCreate.mock.calls[0][0].metadata.residentPaymentId).toBe(residentPaymentId(KEY));
    expect(record(KEY)).toMatchObject({ open: true, paymentIntentId: 'pi_new' });
  });

  it('refusals while autopay is processing never use up the key (round 4, D)', async () => {
    fake.attempt('a1', { status: 'pending', amountCents: 50000 });
    for (let tap = 0; tap < 12; tap += 1)
      expect((await refusal()).code).toBe('failed-precondition');

    fake.attempts.length = 0;
    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });
    expect(mockCreate.mock.calls[0][1]).toEqual({ idempotencyKey: KEY });
  });

  it.each<[string, () => void]>([
    // Another request reused the record and wrote its PaymentIntent back meanwhile.
    ['has a PaymentIntent', () => (record(KEY).paymentIntentId = 'pi_theirs')],
    // The record was freed and another request wrote it afresh.
    ['another request rewrote', () => (record(KEY).writeId = 'theirs')],
  ])('a refusal never frees a record that %s', async (_l, meanwhile) => {
    fake.beforeRead.set(ATTEMPTS_QUERY, () => {
      meanwhile();
      fake.attempt('a1', { status: 'pending', amountCents: 50000 });
    });

    expect((await refusal()).code).toBe('failed-precondition');
    expect(record(KEY)).toMatchObject({ open: true });
  });

  it('refuses, marked for the resident, once the successor keys are used up', async () => {
    // Only records that reached Stripe use up a key (round 4, D).
    seedRecord(KEY, { open: false, closedReason: 'canceled', paymentIntentId: 'pi_0' });
    for (let n = 1; n <= 10; n += 1) {
      seedRecord(`${KEY}~${n}`, {
        open: false,
        closedReason: 'canceled',
        paymentIntentId: `pi_${n}`,
      });
    }

    const err = await refusal();
    expect(err).toMatchObject({ code: 'failed-precondition', details: { userFacing: true } });
    expect(err.message).toMatch(/started too many times today/);
    expect(mockCreate).not.toHaveBeenCalled();
  });
});

describe('a closed record is never replayed or reopened (fix 5)', () => {
  it('a record autopay closed after canceling its PaymentIntent is replaced, not reopened', async () => {
    seedRecord(KEY, { open: false, closedReason: 'canceled', paymentIntentId: 'pi_old' });

    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });

    expect(mockCreate.mock.calls[0][1]).toEqual({ idempotencyKey: `${KEY}~1` });
    expect(mockRetrieve).not.toHaveBeenCalled();
    expect(record(KEY)).toMatchObject({ open: false, paymentIntentId: 'pi_old' });
  });

  it('a replayed PaymentIntent that is now canceled closes its record and gives no dead sheet', async () => {
    // Autopay canceled the sheet's PaymentIntent; its next run hasn't closed the record yet.
    seedRecord(KEY, { open: true, paymentIntentId: 'pi_new' });
    mockCreate.mockImplementation(async () => fake.stripeIntent(true));
    mockRetrieve.mockResolvedValue({ id: 'pi_new', status: 'canceled' });

    const err = await refusal();

    expect(err).toMatchObject({
      code: 'failed-precondition',
      message: 'This payment was canceled. Please tap Pay again to start a new one.',
      details: { userFacing: true },
    });
    expect(record(KEY)).toMatchObject({ open: false, closedReason: 'canceled' });
  });

  it("another guest's record under the same key is not reused", async () => {
    seedRecord(KEY, { open: true, guestId: 'guest-2', paymentIntentId: 'pi_other' });

    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });
    expect(mockCreate.mock.calls[0][1]).toEqual({ idempotencyKey: `${KEY}~1` });
    expect(record(KEY)).toMatchObject({ guestId: 'guest-2', paymentIntentId: 'pi_other' });
  });
});
