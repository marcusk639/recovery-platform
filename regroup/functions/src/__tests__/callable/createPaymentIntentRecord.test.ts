/**
 * Owner decision 2026-12-12 (F4, resident in-flight hold): a resident's own
 * payment is recorded before its PaymentIntent is created, as the autopay
 * path does, so the daily autopay job can hold the amount while that payment
 * may move money. The callable's response shape is unchanged.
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
jest.mock('../../api/firestore', () => ({}));

const mockOrder: string[] = [];
const mockCreate = jest.fn();
jest.mock('../../util/stripe', () => ({
  createStripeClient: jest.fn(() => ({ paymentIntents: { create: mockCreate } })),
  mapStripeError: jest.fn((e: unknown) => e),
}));
const mockRecord = jest.fn();
const mockCreated = jest.fn();
const mockFailed = jest.fn();
// The cap by in-flight autopay is covered by createPaymentIntentInFlightCap.test.ts
// and rent/inFlightCap.test.ts.
jest.mock('../../rent/inFlightCap', () => ({
  assertWithinInFlightCap: jest.fn(async () => undefined),
}));
jest.mock('../../rent/residentPayments', () => ({
  recordResidentPayment: (...a: unknown[]) => mockRecord(...a),
  markResidentPaymentCreated: (...a: unknown[]) => mockCreated(...a),
  markResidentPaymentFailed: (...a: unknown[]) => mockFailed(...a),
}));
jest.mock('../../util/houseRoleStore', () => ({
  ...jest.requireActual('../../util/houseRoleStore'),
  readRoleTier: jest.fn(() => Promise.resolve(null)),
}));
const mockGet = jest.fn();
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(
    jest.fn(() => ({ collection: jest.fn(() => ({ doc: jest.fn(() => ({ get: mockGet })) })) })),
    { FieldValue: { delete: jest.fn() } },
  ),
  app: jest.fn(() => ({})),
  initializeApp: jest.fn(),
}));

import { createPaymentIntent } from '../../callable/payments';

const run = (data: Record<string, unknown> = {}) =>
  (createPaymentIntent as any).run({
    auth: { uid: 'resident-uid', token: {} },
    data: { amount: 50000, houseId: 'house-1', guestId: 'guest-1', ...data },
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockOrder.length = 0;
  mockGet
    .mockResolvedValueOnce({
      exists: true,
      data: () => ({ stripeAccountId: 'acct_h', stripeStatus: 'active' }),
    })
    .mockResolvedValueOnce({
      exists: true,
      data: () => ({ userId: 'resident-uid', houseId: 'house-1', rentOwed: 50000 }),
    });
  mockRecord.mockImplementation(async () => {
    mockOrder.push('record');
    return { id: 'rp_1', created: true };
  });
  mockCreate.mockImplementation(async () => {
    mockOrder.push('create');
    return { id: 'pi_1', status: 'requires_payment_method', client_secret: 'pi_1_secret' };
  });
  mockCreated.mockImplementation(async () => {
    mockOrder.push('created');
    return 'tracked'; // an open record tracks it (round 4, A)
  });
});

describe("createPaymentIntent records the resident's payment", () => {
  it('writes the record before creating the PaymentIntent, names it in metadata, and writes the PaymentIntent back', async () => {
    const result = await run();

    expect(mockOrder).toEqual(['record', 'create', 'created']);
    expect(mockRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        guestId: 'guest-1',
        houseId: 'house-1',
        amountCents: 50000,
        initiatedByUid: 'resident-uid',
        idempotencyKey: expect.stringContaining('guest-1-house-1-'),
      }),
    );
    expect(mockCreate.mock.calls[0][0].metadata).toMatchObject({ residentPaymentId: 'rp_1' });
    expect(mockCreated).toHaveBeenCalledWith('rp_1', expect.objectContaining({ id: 'pi_1' }));
    // Response shape unchanged.
    expect(result).toEqual({ clientSecret: 'pi_1_secret' });
  });

  it('creates nothing when the record cannot be written', async () => {
    mockRecord.mockRejectedValue(new Error('firestore unavailable'));

    await expect(run()).rejects.toMatchObject({ code: 'internal' });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('marks the record when the create fails, and still surfaces the error', async () => {
    const declined = Object.assign(new Error('declined'), { type: 'StripeCardError' });
    mockCreate.mockRejectedValue(declined);

    // A card error reaches the client as its cardholder text, marked (round 5, I4).
    await expect(run()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: 'declined',
      details: { userFacing: true },
    });
    expect(mockFailed).toHaveBeenCalledWith({ id: 'rp_1', created: true }, declined);
    expect(mockCreated).not.toHaveBeenCalled();
  });
});
