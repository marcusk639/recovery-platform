/**
 * Owner decision 2026-12-15 (item 6, the reverse direction of F4): a manual
 * payment is capped by the guest's own autopay money still in flight, from
 * Firestore records only, with no Stripe call. An ACH autopay charge leaves
 * rentOwed unreduced for days; without the cap the resident (or a manager for
 * them) could pay the same balance again and leave an unrequested credit.
 * Which attempts count is pinned in rent/inFlightCap.test.ts; read races and
 * same-key replays in createPaymentIntentInFlightRaces.test.ts.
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
jest.mock('../../util/stripe', () => ({
  createStripeClient: jest.fn(() => ({ paymentIntents: { create: mockCreate } })),
  mapStripeError: jest.fn((e: unknown) => e),
}));
// The real record module runs against the store: the record is written first
// (rent/startResidentPayment.ts, item 6 review fix 1a).
jest.mock('../../util/houseRoleStore', () => ({
  ...jest.requireActual('../../util/houseRoleStore'),
  readRoleTier: jest.fn(() => Promise.resolve(null)),
}));

import { createPaymentIntent } from '../../callable/payments';
import * as fake from './helpers/inFlightCapStore';

const DAY = 24 * 60 * 60 * 1000;
const ATTEMPTS_QUERY =
  'rent-collection-attempts?guestId==guest-1&statusinpending,awaiting_confirmation,charged';

const run = (data: Record<string, unknown> = {}, uid = 'resident-uid') =>
  (createPaymentIntent as any).run({
    auth: { uid, token: {} },
    data: { amount: 50000, houseId: 'house-1', guestId: 'guest-1', ...data },
  });

/** Runs the callable and returns what it threw. */
const refusal = async (data: Record<string, unknown> = {}) =>
  (await run(data).then(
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

/** The payment was refused before anything was sent to Stripe. */
function expectNothingStarted() {
  expect(mockCreate).not.toHaveBeenCalled();
  // The refused request wrote its record first (round 3, 1a), then freed it
  // (round 4, D): the record it created no longer exists.
  const created = fake.reads.filter((r) => r.startsWith('create resident-payment-records/'));
  expect(created).toHaveLength(1);
  expect(fake.store[created[0].slice('create '.length)]).toBeUndefined();
}

describe('createPaymentIntent caps a manual payment by in-flight autopay', () => {
  it('a pending autopay attempt reduces the cap, and the refusal names both amounts', async () => {
    fake.attempt('a1', { status: 'pending', amountCents: 30000 });

    const err = await refusal();

    expect(err.code).toBe('failed-precondition');
    expect(err.message).toBe(
      '$300.00 from autopay is still processing, so the most you can pay now is $200.00.',
    );
    expectNothingStarted();
  });

  it('an amount at the reduced cap succeeds', async () => {
    fake.attempt('a1', { status: 'pending', amountCents: 30000 });

    await expect(run({ amount: 20000 })).resolves.toEqual({ clientSecret: 'pi_new_secret' });
    expect(mockCreate.mock.calls[0][0].amount).toBe(20000);
  });

  it('a reconciled charged attempt holds until its payment is applied, then no longer', async () => {
    fake.attempt('a1', {
      status: 'charged',
      amountCents: 30000,
      paymentIntentId: 'pi_auto',
      reconciledAt: fake.stamp(DAY),
    });
    fake.store['payments/pi_auto'] = { amount: 30000, status: 'succeeded' };

    expect((await refusal()).code).toBe('failed-precondition');
    expectNothingStarted();

    fake.store['payments/pi_auto'] = { amount: 30000, status: 'succeeded', rentApplied: true };
    await expect(run()).resolves.toEqual({ clientSecret: 'pi_new_secret' });
  });

  it('only counted attempts reduce the cap: a stale one Stripe says moved no money does not', async () => {
    fake.attempt('a1', {
      status: 'pending',
      amountCents: 30000,
      createdAt: fake.ago(11 * DAY),
      needsReconciliation: true,
      staleCheck: { status: 'canceled', intentId: null, at: fake.ago(DAY) },
    });
    fake.attempt('a2', { status: 'pending', amountCents: 10000 });

    expect((await refusal()).message).toBe(
      '$100.00 from autopay is still processing, so the most you can pay now is $400.00.',
    );
  });

  it('refuses when nothing is left to pay, and creates no PaymentIntent', async () => {
    fake.attempt('a1', { status: 'pending', amountCents: 30000 });
    fake.attempt('a2', {
      status: 'awaiting_confirmation',
      amountCents: 20000,
      paymentIntentId: 'pi_2',
    });

    const err = await refusal({ amount: 100 });

    expect(err.code).toBe('failed-precondition');
    expect(err.message).toBe(
      'An autopay payment of $500.00 is still processing. Nothing more can be paid until it clears.',
    );
    expectNothingStarted();
  });

  it.each(['rent-collection-attempts', 'payments', 'guests'])(
    'refuses as unavailable when %s cannot be read, with no create',
    async (collection) => {
      fake.attempt('a1', {
        status: 'awaiting_confirmation',
        amountCents: 100,
        paymentIntentId: 'pi_a',
      });
      fake.failing.add(collection);

      const err = await refusal({ amount: 100 });

      expect(err.code).toBe('unavailable');
      expect(err.message).toMatch(/try again shortly/);
      expectNothingStarted();
    },
  );

  it.each([
    ['a string', '30000'],
    ['NaN', NaN],
    ['negative', -30000],
    ['missing', undefined],
  ])(
    'refuses when an in-flight amount is malformed (%s), never widening the cap',
    async (_l, amountCents) => {
      fake.attempt('a1', { status: 'pending', amountCents });

      const err = await refusal({ amount: 100 });

      expect(err.code).toBe('failed-precondition');
      expect(err.message).toMatch(/can't be paid online right now/);
      expectNothingStarted();
    },
  );

  it('checks authorization before reading anything about in-flight money', async () => {
    // With this attempt the cap refuses (failed-precondition), so a cap run
    // before the authorization check would surface instead of permission-denied.
    fake.attempt('a1', { status: 'pending', amountCents: 30000 });

    await expect(run({}, 'stranger-uid')).rejects.toMatchObject({ code: 'permission-denied' });
    expect(fake.reads).not.toContain(ATTEMPTS_QUERY);

    // Control: the same request from the resident does reach the cap.
    expect((await refusal()).code).toBe('failed-precondition');
    expect(fake.reads).toContain(ATTEMPTS_QUERY);
  });
});

describe('which refusals the app may show as written (details.userFacing)', () => {
  const marked = { userFacing: true };

  it.each<[string, () => void, Record<string, unknown>]>([
    ['the in-flight cap', () => fake.attempt('a1', { status: 'pending', amountCents: 30000 }), {}],
    ['nothing owed', () => (fake.store['guests/guest-1'].rentOwed = 0), {}],
    ['more than owed', () => undefined, { amount: 60000 }],
    ['a malformed balance', () => (fake.store['guests/guest-1'].rentOwed = '5000'), {}],
    ['an unreadable in-flight record', () => fake.failing.add('rent-collection-attempts'), {}],
  ])('%s is marked user-facing', async (_l, setup, data) => {
    setup();
    expect((await refusal(data)).details).toEqual(marked);
  });

  it('a refusal not written for residents is not marked', async () => {
    // Round 4: the house-not-ready refusal is now resident wording, marked
    // (createPaymentIntentWriteBack.test.ts); an authorization refusal is not.
    const err = (await (createPaymentIntent as any)
      .run({
        auth: { uid: 'stranger-uid', token: {} },
        data: { amount: 100, houseId: 'house-1', guestId: 'guest-1' },
      })
      .catch((e: unknown) => e)) as { code: string; details?: unknown };
    expect(err.code).toBe('permission-denied');
    expect(err.details).toBeUndefined();
  });
});
