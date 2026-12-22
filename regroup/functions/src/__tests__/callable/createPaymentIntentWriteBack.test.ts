/**
 * createPaymentIntent never leaves a live PaymentIntent on a closed record
 * (item 6, round 4, A). The scheduler's holds and its race re-read see only
 * open records, so a PaymentIntent tracked by a closed one would be invisible
 * to autopay. The PaymentIntent id is written back in a transaction that reads
 * `open`; if the record was closed or freed meanwhile, the new PaymentIntent
 * (its secret not yet handed out) is canceled and the request refused.
 *
 * Also: a reused record whose key Stripe answers with a cached error or a
 * mismatch is marked spent, so the next tap uses a successor key (C); a
 * record over a day old is not reused (E).
 */

jest.mock('firebase-functions/v2/https', () => {
  const actual = jest.requireActual('firebase-functions/v2/https');
  return {
    ...actual,
    onCall: (_o: any, handler?: Function) => ({ run: typeof _o === 'function' ? _o : handler }),
  };
});
const mockLogError = jest.fn();
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: (...a: unknown[]) => mockLogError(...a), warn: jest.fn() },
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
const mockCancel = jest.fn();
const mockRetrieve = jest.fn();
jest.mock('../../util/stripe', () => ({
  createStripeClient: jest.fn(() => ({
    paymentIntents: { create: mockCreate, cancel: mockCancel, retrieve: mockRetrieve },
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
const RESTART = "This payment couldn't be started. Please tap Pay again.";
const GENERIC = "Couldn't start the payment. Please try again.";
const path = (key: string) => `resident-payment-records/${residentPaymentId(key)}`;
const record = (key: string) => fake.store[path(key)];
/** Another request's open record under KEY, with no PaymentIntent yet. */
const seedTheirs = (extra: Record<string, unknown> = {}) => {
  fake.store[path(KEY)] = {
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 20000,
    open: true,
    writeId: 'theirs',
    createdAt: fake.ago(HOUR / 6),
    ...extra,
  };
};
/** The create resolves only after `meanwhile` ran, as if it landed during Stripe's call. */
const createThen = (meanwhile: () => void) =>
  mockCreate.mockImplementation(async () => {
    meanwhile();
    return fake.stripeIntent(false);
  });

const run = () =>
  (createPaymentIntent as any).run({
    auth: { uid: 'resident-uid', token: {} },
    data: { amount: 20000, houseId: 'house-1', guestId: 'guest-1', idempotencyKey: KEY },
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
  mockCancel.mockResolvedValue({ id: 'pi_new', status: 'canceled' });
});

describe('a record closed or freed while this request creates its PaymentIntent (A)', () => {
  it.each<[string, () => void]>([
    // (1) The request that wrote it was refused by the cap and freed it.
    ['freed by its writer after a refusal', () => delete fake.store[path(KEY)]],
    // (1) As before round 4: closed by its writer after a refusal.
    [
      'closed by its writer',
      () => Object.assign(record(KEY), { open: false, closedReason: 'refused_before_create' }),
    ],
    // (3) Over an hour with no PaymentIntent: the daily job found none at Stripe and closed it.
    [
      'closed by the daily job',
      () => Object.assign(record(KEY), { open: false, closedReason: 'no_payment_intent' }),
    ],
  ])('%s: the new PaymentIntent is canceled and the request refused', async (_l, meanwhile) => {
    seedTheirs(_l.includes('daily job') ? { createdAt: fake.ago(2 * HOUR) } : {});
    createThen(meanwhile);

    const err = await refusal();

    expect(err).toMatchObject({
      code: 'failed-precondition',
      message: RESTART,
      details: { userFacing: true },
    });
    expect(mockCancel).toHaveBeenCalledWith('pi_new');
    expect(record(KEY)?.paymentIntentId).toBeUndefined();
  });

  it('a cancel that fails is logged with ids, and the request still refused', async () => {
    seedTheirs();
    createThen(() => delete fake.store[path(KEY)]);
    mockCancel.mockRejectedValue(new Error('stripe down'));

    expect((await refusal()).message).toBe(RESTART);
    expect(mockLogError).toHaveBeenCalledWith(
      expect.stringContaining('could not cancel'),
      expect.objectContaining({ intentId: 'pi_new', recordId: residentPaymentId(KEY) }),
    );
  });

  it('a write-back that fails cancels too, and refuses as unavailable', async () => {
    fake.failing.add('update:resident-payment-records');

    const err = await refusal();

    expect(err).toMatchObject({ code: 'unavailable', details: { userFacing: true } });
    expect(mockCancel).toHaveBeenCalledWith('pi_new');
  });

  it('(2) a 409 for a key in use never closes the record of this request', async () => {
    const inUse = Object.assign(new Error('in use'), {
      type: 'StripeInvalidRequestError',
      statusCode: 409,
      code: 'idempotency_key_in_use',
    });
    mockCreate.mockRejectedValue(inUse);

    // Sanitized (round 5, I4): not Stripe's text.
    await expect(run()).rejects.toMatchObject({ message: GENERIC });
    expect(record(KEY)).toMatchObject({ open: true });
  });
});

describe("a reused record whose key Stripe won't take again (C)", () => {
  const replayed500 = Object.assign(new Error('An unknown error occurred'), {
    type: 'StripeAPIError',
    statusCode: 500,
    headers: { 'idempotent-replayed': 'true' },
  });
  const mismatch = Object.assign(
    new Error('Keys for idempotent requests can only be used with the same parameters'),
    {
      type: 'StripeIdempotencyError',
      statusCode: 400,
    },
  );

  it.each([
    ['a cached 500', replayed500],
    ['an idempotency mismatch', mismatch],
  ])(
    '%s: the record is marked spent, left open, and the next tap uses a successor key',
    async (_l, err) => {
      seedTheirs();
      mockCreate.mockRejectedValueOnce(err);

      const first = await refusal();
      expect(first).toMatchObject({
        code: 'failed-precondition',
        message: RESTART,
        details: { userFacing: true },
      });
      expect(record(KEY)).toMatchObject({ open: true, stripeKeySpentAt: expect.any(String) });

      await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });
      expect(mockCreate.mock.calls[1][1]).toEqual({ idempotencyKey: `${KEY}~1` });
    },
  );
});

describe('reuse and the setup refusal', () => {
  it('a same-key record over a day old with no PaymentIntent is not reused (E)', async () => {
    seedTheirs({ createdAt: fake.ago(25 * HOUR) });

    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });
    expect(mockCreate.mock.calls[0][1]).toEqual({ idempotencyKey: `${KEY}~1` });
    expect(record(KEY)).not.toHaveProperty('paymentIntentId');
  });

  it('a house not set up for payments is refused in resident language, marked', async () => {
    fake.store['houses/house-1'] = { ...fake.store['houses/house-1'], stripeStatus: 'pending' };

    expect(await refusal()).toMatchObject({
      code: 'failed-precondition',
      message:
        "This house isn't set up for online payments yet. Please contact your house manager.",
      details: { userFacing: true },
    });
  });
});

describe("Stripe's create errors reach the app sanitized (round 5, I4)", () => {
  it("a card decline keeps Stripe's cardholder message, marked", async () => {
    mockCreate.mockRejectedValue(
      Object.assign(new Error('Your card was declined.'), {
        type: 'StripeCardError',
        code: 'card_declined',
      }),
    );

    expect(await refusal()).toMatchObject({
      code: 'failed-precondition',
      message: 'Your card was declined.',
      details: { userFacing: true },
    });
  });

  it('any other Stripe error gets a generic message, unmarked, and is logged by ids', async () => {
    const leaky = Object.assign(new Error("No such destination: 'acct_1AbCdEf'"), {
      type: 'StripeInvalidRequestError',
      code: 'resource_missing',
    });
    mockCreate.mockRejectedValue(leaky);

    const err = await refusal();

    expect(err).toMatchObject({ code: 'invalid-argument', message: GENERIC });
    expect(err.details).toBeUndefined();
    expect(JSON.stringify(err)).not.toContain('acct_');
    expect(mockLogError).toHaveBeenCalledWith(
      expect.stringContaining('create failed'),
      expect.objectContaining({ guestId: 'guest-1', recordId: residentPaymentId(KEY) }),
    );
  });

  it("a replay whose read-back fails gets the generic text too, never Stripe's (round 6)", async () => {
    seedTheirs({ paymentIntentId: 'pi_new' }); // an open record whose create returned: a replay
    mockCreate.mockImplementation(async () => fake.stripeIntent(true));
    mockRetrieve.mockRejectedValue(
      Object.assign(new Error("No such payment_intent: 'pi_new'; it exists on account acct_9ZyX"), {
        type: 'StripeInvalidRequestError',
      }),
    );

    const err = await refusal();

    expect(err).toMatchObject({ message: GENERIC });
    expect(JSON.stringify(err)).not.toContain('acct_');
  });
});
