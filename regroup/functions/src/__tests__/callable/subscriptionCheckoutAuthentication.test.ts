// S4: 3-D Secure at checkout is a two-call round trip. The first call stops
// before any subscription (the browser must authenticate the card), so it frees
// the checkout lock and hands the browser the step; the second call names the
// authenticated SetupIntent and goes through the same guard and lock as any
// checkout, so the round trip can't be used to start a second subscription.

class HttpsError extends Error {
  code: string;
  details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
}
jest.mock('firebase-functions/v2/https', () => ({
  onCall: (_opts: unknown, handler: Function) => handler,
  HttpsError,
}));
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));
jest.mock('firebase-functions/params', () => ({
  defineSecret: jest.fn((name: string) => ({ name })),
}));
jest.mock('stripe', () => jest.fn().mockImplementation(() => ({})));
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(
    jest.fn(() => ({})),
    {},
  ),
}));

const mockInitializeTierCustomer = jest.fn();
const mockFindLive = jest.fn();
const mockDiscardOthers = jest.fn();
jest.mock('../../api/stripe', () => ({
  initializeTierCustomer: (...a: unknown[]) => mockInitializeTierCustomer(...a),
  discardOtherCheckoutCustomers: (...a: unknown[]) => mockDiscardOthers(...a),
  findLiveSubscriptionForUser: (...a: unknown[]) => mockFindLive(...a),
  failedBeforeSubscription: (e: { beforeSubscription?: boolean } | null) => !!e?.beforeSubscription,
}));

let mockStored: Record<string, any> | undefined;
jest.mock('../../api/firestore', () => ({
  userCollection: { doc: (id: string) => ({ id }) },
  ratsFirestore: {
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: mockStored !== undefined, data: () => mockStored }),
        update: (_ref: unknown, data: Record<string, unknown>) => {
          if (!mockStored) return;
          if ('subscriptionMetadata' in data) {
            mockStored.subscriptionMetadata = data.subscriptionMetadata;
          }
          if ('subscriptionMetadata.checkoutStartedAt' in data) {
            mockStored.subscriptionMetadata = {
              ...mockStored.subscriptionMetadata,
              checkoutStartedAt: data['subscriptionMetadata.checkoutStartedAt'],
            };
          }
        },
      }),
  },
  getUser: jest.fn(async () => mockStored),
  updateUser: jest.fn(),
  getHouse: jest.fn(),
  upsertSubscriptionDoc: jest.fn(),
}));
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  writeOperatorSubscription: jest.fn(async (_uid: string, meta: object) => ({
    ...meta,
    houses: {},
  })),
}));
jest.mock('../../util/email', () => ({ sendEmail: jest.fn(), regroupEmail: 'x@y.z' }));
jest.mock('../../api/stripeDeletion', () => ({ closeOperatorBilling: jest.fn() }));
jest.mock('../../util/operatorHouses', () => ({ setOperatorHousesStatus: jest.fn() }));
jest.mock('../../util/houseRoles', () => ({ isPrimaryOwner: jest.fn() }));
// The account's live custom claims, which checkoutGuard reads (D1a); none by default.
const mockLiveClaims = jest.fn(async (_uid: string): Promise<Record<string, unknown>> => ({}));
jest.mock('../../util/houseRoleStore', () => ({
  ...jest.requireActual('../../util/houseRoleStore'),
  liveClaims: (uid: string) => mockLiveClaims(uid),
}));
const mockIsSalesOpen = jest.fn();
jest.mock('../../util/salesSwitch', () => ({ isSalesOpen: () => mockIsSalesOpen() }));
jest.mock('../../util/superAdminClaim', () => ({
  grantPotentialSuperAdminClaim: jest.fn().mockResolvedValue(true),
}));

import { createOperatorSubscription } from '../../callable/subscriptions';
import { CHECKOUT_REFUSAL_MESSAGES } from '../../util/checkoutGuard';
import { writeOperatorSubscription } from '../../util/operatorSubscriptionWrite';

const NEVER_SUBSCRIBED = { status: '', subscriptionId: '', customerId: '', houses: {} };
const checkout = (extra: object = {}) =>
  (createOperatorSubscription as unknown as Function)({
    auth: { uid: 'user-1' },
    data: {
      user: { id: 'user-1', email: 'op@test.com', subscriptionMetadata: NEVER_SUBSCRIBED },
      paymentMethod: 'pm_test',
      houseType: 'traditional',
      tier: 'starter',
      ...extra,
    },
  });
const storeUser = (subscriptionMetadata: object) => {
  mockStored = { id: 'user-1', subscriptionMetadata: { ...subscriptionMetadata } };
};
// What initializeTierCustomer throws for a card that needs 3-D Secure: marked
// as before any subscription (api/cardValidation.ts).
const authenticationRequired = () =>
  Object.assign(
    new HttpsError('failed-precondition', 'Your bank needs you to confirm this card.', {
      reason: 'card-authentication-required',
      setupIntentId: 'seti_3ds',
      clientSecret: 'seti_3ds_secret_x',
    }),
    { beforeSubscription: true },
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockFindLive.mockResolvedValue(null);
  mockDiscardOthers.mockResolvedValue(0);
  mockIsSalesOpen.mockResolvedValue(true);
  mockStored = undefined;
  process.env.TIER_BILLING_ENABLED = 'true';
  process.env.STRIPE_PRICE_TRAD_STARTER = 'price_starter';
  mockInitializeTierCustomer.mockResolvedValue({
    customerId: 'cus_3ds',
    subscriptionId: 'sub_new',
    status: 'trialing',
    tier: 'starter',
    houseType: 'traditional',
  });
});
afterEach(() => {
  delete process.env.TIER_BILLING_ENABLED;
  delete process.env.STRIPE_PRICE_TRAD_STARTER;
});

describe('createOperatorSubscription: the 3-D Secure round trip', () => {
  it('first call: frees the lock and hands the browser the step, details intact', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockInitializeTierCustomer.mockRejectedValue(authenticationRequired());

    const error = await checkout().catch((e: unknown) => e);

    expect(error).toMatchObject({
      code: 'failed-precondition',
      details: {
        reason: 'card-authentication-required',
        setupIntentId: 'seti_3ds',
        clientSecret: 'seti_3ds_secret_x',
      },
    });
    // No subscription could exist, so the authentication step holds no lock.
    expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBe(0);
    // A first call names no SetupIntent.
    expect(mockInitializeTierCustomer.mock.calls[0][7]).toBeUndefined();
  });

  it('second call: passes the SetupIntent to Stripe under a new lock and attempt key', async () => {
    storeUser(NEVER_SUBSCRIBED);

    await checkout({ setupIntentId: 'seti_3ds' });

    const call = mockInitializeTierCustomer.mock.calls[0];
    expect(call[7]).toBe('seti_3ds');
    expect(call[6]).toEqual({ key: expect.stringMatching(/^\d+$/), beforeCreate: expect.any(Function) });
  });

  it.each(['pi_123', 'seti_', 'seti_abc def', 'cus_1', ''])(
    'refuses a malformed SetupIntent id (%p) before the lock or Stripe',
    async (setupIntentId) => {
      storeUser(NEVER_SUBSCRIBED);
      await expect(checkout({ setupIntentId })).rejects.toMatchObject({ code: 'invalid-argument' });
      expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBeUndefined();
      expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
    },
  );

  it('second call: a plan started meanwhile (another tab) is refused before Stripe', async () => {
    storeUser({ ...NEVER_SUBSCRIBED, status: 'trialing', subscriptionId: 'sub_other' });

    await expect(checkout({ setupIntentId: 'seti_3ds' })).rejects.toMatchObject({
      details: { reason: 'plan-exists' },
    });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it('second call: another checkout holding the lock is refused before Stripe', async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: Date.now() - 5_000 });

    await expect(checkout({ setupIntentId: 'seti_3ds' })).rejects.toMatchObject({
      message: CHECKOUT_REFUSAL_MESSAGES['checkout-in-progress'],
    });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it('second call: a subscription Stripe has that the record does not show is refused', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockFindLive.mockResolvedValue({ id: 'sub_unrecorded' });

    await expect(checkout({ setupIntentId: 'seti_3ds' })).rejects.toMatchObject({
      details: { reason: 'unrecorded-subscription' },
    });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it('second call refused before any subscription (an unusable SetupIntent): the lock is freed', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockInitializeTierCustomer.mockRejectedValue(
      Object.assign(new HttpsError('failed-precondition', "We couldn't use this card confirmation."), {
        beforeSubscription: true,
      }),
    );

    await expect(checkout({ setupIntentId: 'seti_3ds' })).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBe(0);
    expect(mockDiscardOthers).not.toHaveBeenCalled();
  });

  it("S4 review: once the plan is recorded, deletes the operator's other checkout customers, keeping the subscribed one", async () => {
    storeUser(NEVER_SUBSCRIBED);
    const order: string[] = [];
    (writeOperatorSubscription as jest.Mock).mockImplementationOnce(async (_uid: string, meta: object) => {
      order.push('record');
      return { ...meta, houses: {} };
    });
    mockDiscardOthers.mockImplementation(async () => {
      order.push('sweep');
      return 1;
    });

    await checkout({ setupIntentId: 'seti_3ds' });

    expect(mockDiscardOthers).toHaveBeenCalledWith('user-1', 'op@test.com', 'cus_3ds');
    expect(order).toEqual(['record', 'sweep']);
  });

  it('the legacy path (tier billing turned off mid-call) refuses a SetupIntent and frees the lock', async () => {
    storeUser(NEVER_SUBSCRIBED);
    // The flag is read before and after the sales switch: off by the second read.
    mockIsSalesOpen.mockImplementation(async () => {
      delete process.env.TIER_BILLING_ENABLED;
      return true;
    });

    await expect(checkout({ setupIntentId: 'seti_3ds' })).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBe(0);
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });
});
