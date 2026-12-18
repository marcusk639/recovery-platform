// createOperatorSubscription with the real api/stripe.ts (only the Stripe client
// is faked): a subscription create Stripe refuses outright is marked by
// initializeTierCustomer and the callable then frees the lock, deletes the
// unused customer and answers failed-precondition. The other checkout tests
// mock api/stripe and fake the marking; this one joins the two halves.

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
jest.mock('firebase-admin', () => ({
  firestore: Object.assign(
    jest.fn(() => ({})),
    {},
  ),
}));

const mockSubscriptionsCreate = jest.fn();
const mockCustomersCreate = jest.fn();
const mockCustomersDel = jest.fn();
jest.mock('stripe', () =>
  jest.fn().mockImplementation(() => ({
    subscriptions: {
      create: (...a: unknown[]) => mockSubscriptionsCreate(...a),
      // No subscription in Stripe that the record doesn't show.
      list: async () => ({ data: [] }),
      search: async () => ({ data: [] }),
    },
    customers: {
      create: (...a: unknown[]) => mockCustomersCreate(...a),
      del: (...a: unknown[]) => mockCustomersDel(...a),
      list: async () => ({ data: [] }),
    },
    setupIntents: { create: async () => ({ status: 'succeeded' }) },
  })),
);

// One stored user doc, read and written through the guard's transaction.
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
const mockWriteOperatorSubscription = jest.fn();
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  writeOperatorSubscription: (...a: unknown[]) => mockWriteOperatorSubscription(...a),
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
jest.mock('../../util/salesSwitch', () => ({ isSalesOpen: async () => true }));
jest.mock('../../util/superAdminClaim', () => ({
  grantPotentialSuperAdminClaim: jest.fn().mockResolvedValue(true),
}));

import { createOperatorSubscription } from '../../callable/subscriptions';
import { stripeRefusalMessages } from '../../util/stripe';

const checkout = () =>
  (createOperatorSubscription as unknown as Function)({
    auth: { uid: 'user-1' },
    data: {
      user: {
        id: 'user-1',
        email: 'op@test.com',
        subscriptionMetadata: { status: '', subscriptionId: '', customerId: '' },
      },
      paymentMethod: 'pm_test',
      houseType: 'traditional',
      tier: 'starter',
    },
  });
const lockOf = () => mockStored?.subscriptionMetadata?.checkoutStartedAt;
const stripeError = (type: string, statusCode: number, extra: object = {}) =>
  Object.assign(new Error('Stripe says no'), { type, statusCode, requestId: 'req_1', ...extra });

beforeEach(() => {
  jest.clearAllMocks();
  process.env.TIER_BILLING_ENABLED = 'true';
  process.env.STRIPE_PRICE_TRAD_STARTER = 'price_starter';
  mockStored = {
    id: 'user-1',
    subscriptionMetadata: { status: '', subscriptionId: '', customerId: '', houses: {} },
  };
  mockCustomersCreate.mockResolvedValue({ id: 'cus_new' });
  mockCustomersDel.mockResolvedValue({ id: 'cus_new', deleted: true });
});
afterEach(() => {
  delete process.env.TIER_BILLING_ENABLED;
  delete process.env.STRIPE_PRICE_TRAD_STARTER;
});

describe('checkout when Stripe refuses the subscription create, through the real api/stripe', () => {
  it('no default payment method: lock freed, customer deleted, failed-precondition', async () => {
    mockSubscriptionsCreate.mockRejectedValue(
      stripeError('StripeInvalidRequestError', 400, { code: 'resource_missing', param: 'customer' }),
    );
    await expect(checkout()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: stripeRefusalMessages().checkout.request,
    });
    expect(lockOf()).toBe(0);
    expect(mockCustomersDel).toHaveBeenCalledWith('cus_new');
    expect(mockWriteOperatorSubscription).not.toHaveBeenCalled();
  });

  it('an archived price: lock freed, and the operator is sent to support', async () => {
    mockSubscriptionsCreate.mockRejectedValue(
      stripeError('StripeInvalidRequestError', 400, { param: 'items[0][price]' }),
    );
    await expect(checkout()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: stripeRefusalMessages().checkout.plan,
    });
    expect(lockOf()).toBe(0);
  });

  it('a Stripe 5xx keeps the lock and the customer, and is thrown as it is', async () => {
    const down = stripeError('StripeAPIError', 500);
    mockSubscriptionsCreate.mockRejectedValue(down);
    await expect(checkout()).rejects.toBe(down);
    expect(lockOf()).toBeGreaterThan(0);
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('a 409 idempotency conflict keeps the lock: the same request may still create it', async () => {
    mockSubscriptionsCreate.mockRejectedValue(
      stripeError('StripeInvalidRequestError', 409, { code: 'idempotency_key_in_use' }),
    );
    await expect(checkout()).rejects.toMatchObject({ statusCode: 409 });
    expect(lockOf()).toBeGreaterThan(0);
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });

  it('a card declined as the customer is created: lock freed, card message, no subscription asked for', async () => {
    mockCustomersCreate.mockRejectedValue(
      stripeError('StripeCardError', 402, { code: 'card_declined', decline_code: 'generic_decline' }),
    );
    await expect(checkout()).rejects.toMatchObject({
      code: 'failed-precondition',
      message: stripeRefusalMessages().checkout.card,
    });
    expect(lockOf()).toBe(0);
    expect(mockSubscriptionsCreate).not.toHaveBeenCalled();
    expect(mockCustomersDel).not.toHaveBeenCalled();
    expect(mockWriteOperatorSubscription).not.toHaveBeenCalled();
  });

  it('the success path is unchanged: the record is written and the customer kept', async () => {
    mockSubscriptionsCreate.mockResolvedValue({
      id: 'sub_new',
      status: 'trialing',
      items: { data: [{ id: 'si_1', current_period_end: 1700000000 }] },
    });
    mockWriteOperatorSubscription.mockImplementation(async (_uid: string, meta: object) => ({
      ...meta,
      houses: {},
    }));
    const result = await checkout();
    expect(result.subscriptionMetadata).toMatchObject({
      subscriptionId: 'sub_new',
      customerId: 'cus_new',
      status: 'trialing',
    });
    expect(mockCustomersDel).not.toHaveBeenCalled();
  });
});
