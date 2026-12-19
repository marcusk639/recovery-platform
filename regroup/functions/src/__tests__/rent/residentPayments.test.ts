/**
 * The resident-payment record (rent/residentPayments.ts): written before the
 * create, keyed by the idempotency key so a replay reuses it, and closed on a
 * failed create only when Stripe certainly made nothing.
 */
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
jest.mock('../../api/firestore', () => ({
  ratsFirestore: require('../helpers/memFirestore').memDb,
  residentPaymentCollection: require('../helpers/memFirestore').memDb.collection(
    'resident-payment-records',
  ),
}));

import { mem, memDb } from '../helpers/memFirestore';
import {
  closeResidentPayment,
  freeResidentPayment,
  markResidentPaymentCreated,
  markResidentPaymentKeySpent,
  markResidentPaymentFailed,
  recordResidentPayment,
  residentPaymentId,
} from '../../rent/residentPayments';

const input = {
  idempotencyKey: 'guest-1-house-1-2026-12-12',
  guestId: 'guest-1',
  houseId: 'house-1',
  amountCents: 50000,
  initiatedByUid: 'resident-uid',
  nowIso: '2026-12-12T10:00:00.000Z',
};
const stored = (id: string) => mem.get(`resident-payment-records/${id}`);
const stripeError = (type: string) => Object.assign(new Error('x'), { type });

beforeEach(() => mem.reset());

it('records an open, resident-initiated payment under an id derived from the idempotency key', async () => {
  const record = await recordResidentPayment(input);

  expect(record).toEqual({
    id: residentPaymentId(input.idempotencyKey),
    created: true,
    writeId: expect.any(String),
  });
  expect(record.id).toMatch(/^rp_[0-9a-f]{40}$/);
  expect(record.id).not.toContain('guest-1');
  expect(stored(record.id)).toEqual({
    source: 'resident',
    guestId: 'guest-1',
    houseId: 'house-1',
    amountCents: 50000,
    initiatedByUid: 'resident-uid',
    open: true,
    needsReconciliation: false,
    createdAt: '2026-12-12T10:00:00.000Z',
    // Which request wrote it, so only that request frees it (round 4, D).
    writeId: record.writeId,
  });
});

it('a replay (same key) reuses the record and does not overwrite it', async () => {
  const first = await recordResidentPayment(input);
  await markResidentPaymentCreated(first.id, { id: 'pi_1', status: 'requires_payment_method' });

  const replay = await recordResidentPayment({ ...input, nowIso: '2026-12-12T11:00:00.000Z' });

  expect(replay).toEqual({ id: first.id, created: false });
  expect(stored(first.id)).toMatchObject({ paymentIntentId: 'pi_1', createdAt: input.nowIso });
});

it('closes its own record when Stripe certainly made nothing', async () => {
  const record = await recordResidentPayment(input);
  await markResidentPaymentFailed(record, stripeError('StripeInvalidRequestError'));
  expect(stored(record.id)).toMatchObject({
    open: false,
    failureType: 'StripeInvalidRequestError',
  });
});

it.each([
  ['an unknown error, which may have left a PaymentIntent', stripeError('StripeAPIError'), true],
  [
    "a replay's failure, whose record belongs to the first request",
    stripeError('StripeIdempotencyError'),
    false,
  ],
])('leaves the record open after %s', async (_label, err, created) => {
  const record = await recordResidentPayment(input);
  await markResidentPaymentFailed({ ...record, created }, err);
  expect(stored(record.id)).toMatchObject({ open: true });
});

describe('closed records stay closed (item 6 review, fix 5)', () => {
  it('writes nothing onto a closed record, and says so', async () => {
    const record = await recordResidentPayment(input);
    await closeResidentPayment(record.id, 'canceled');
    await expect(
      markResidentPaymentCreated(record.id, { id: 'pi_1', status: 'requires_payment_method' }),
    ).resolves.toBe('closed');
    expect(stored(record.id)).toMatchObject({ open: false, closedReason: 'canceled' });
    expect(stored(record.id)).not.toHaveProperty('paymentIntentId');
  });

  it('closes a record with its reason, and never throws', async () => {
    const record = await recordResidentPayment(input);
    await closeResidentPayment(record.id, 'refused_before_create');
    expect(stored(record.id)).toMatchObject({ open: false, closedReason: 'refused_before_create' });
    await expect(closeResidentPayment('rp_missing', 'canceled')).resolves.toBeUndefined();
  });
});

describe('the PaymentIntent is written back only onto an open record (round 4, A)', () => {
  const intent = { id: 'pi_1', status: 'requires_payment_method' };

  it('tracks it on an open record', async () => {
    const record = await recordResidentPayment(input);
    await expect(markResidentPaymentCreated(record.id, intent)).resolves.toBe('tracked');
    expect(stored(record.id)).toMatchObject({ open: true, paymentIntentId: 'pi_1' });
  });

  it('reports a record freed meanwhile as closed', async () => {
    await expect(markResidentPaymentCreated(residentPaymentId('gone'), intent)).resolves.toBe(
      'closed',
    );
  });

  it('reports a failed write-back as unknown, and never throws', async () => {
    const record = await recordResidentPayment(input);
    mem.beforeCommit = async () => {
      throw new Error('firestore unavailable');
    };
    await expect(markResidentPaymentCreated(record.id, intent)).resolves.toBe('unknown');
    mem.beforeCommit = null;
  });
});

describe('a concurrent-key error never closes the record (round 4, A2)', () => {
  it.each([
    [
      'an idempotency mismatch',
      Object.assign(new Error('x'), { type: 'StripeIdempotencyError', statusCode: 400 }),
    ],
    [
      'a 409: the key is in use by another request',
      Object.assign(new Error('x'), {
        type: 'StripeInvalidRequestError',
        statusCode: 409,
        code: 'idempotency_key_in_use',
      }),
    ],
  ])("leaves this request's record open after %s", async (_l, err) => {
    const record = await recordResidentPayment(input);
    await markResidentPaymentFailed(record, err);
    expect(stored(record.id)).toMatchObject({ open: true });
  });
});

describe('a refusal before Stripe frees the record (round 4, D)', () => {
  it("deletes this request's own record when it has no PaymentIntent", async () => {
    const record = await recordResidentPayment(input);
    await freeResidentPayment(record);
    expect(stored(record.id)).toBeUndefined();
  });

  it('keeps a record that has a PaymentIntent, or that another request rewrote', async () => {
    const withIntent = await recordResidentPayment(input);
    await markResidentPaymentCreated(withIntent.id, {
      id: 'pi_1',
      status: 'requires_payment_method',
    });
    await freeResidentPayment(withIntent);
    expect(stored(withIntent.id)).toMatchObject({ open: true, paymentIntentId: 'pi_1' });

    const mine = await recordResidentPayment({ ...input, idempotencyKey: 'k2' });
    await memDb.doc(`resident-payment-records/${mine.id}`).delete();
    const theirs = await recordResidentPayment({ ...input, idempotencyKey: 'k2' });
    await freeResidentPayment(mine);
    expect(stored(theirs.id)).toMatchObject({ open: true, writeId: theirs.writeId });
  });

  it('never throws', async () => {
    await expect(
      freeResidentPayment({ id: 'rp_missing', created: true, writeId: 'w' }),
    ).resolves.toBeUndefined();
  });
});

describe('a spent Stripe key is marked, not closed (round 4, C)', () => {
  it('marks the record so the next request uses a successor key, and leaves it open', async () => {
    const record = await recordResidentPayment(input);
    await markResidentPaymentKeySpent(record.id, '2026-12-12T10:05:00.000Z');
    expect(stored(record.id)).toMatchObject({
      open: true,
      stripeKeySpentAt: '2026-12-12T10:05:00.000Z',
    });
  });
});
