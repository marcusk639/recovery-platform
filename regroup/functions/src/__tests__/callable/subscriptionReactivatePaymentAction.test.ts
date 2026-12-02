// S4: Reactivate has no trial, so Stripe charges the saved card as it creates
// the replacement. A card whose bank asks for 3-D Secure leaves the replacement
// `incomplete` with its first payment `requires_action` (Stripe's default
// payment_behavior, allow_incomplete). The replacement is recorded as for any
// other status, and the browser is handed the payment's client secret, so the
// operator can authenticate it there (stripe.handleNextAction).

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

// As the real one: the replacement carries the houses map of the record it was given.
let mockReplacementStatus = 'active';
const mockReactivate = jest.fn(async (_customer: string, meta: { houses?: object }) => ({
  subscriptionId: 'sub_new',
  customerId: 'cus_1',
  status: mockReplacementStatus,
  houseType: 'traditional',
  tier: 'professional',
  houses: meta.houses ?? {},
}));
const mockFindLive = jest.fn();
const mockIsUnrecordedReplacement = jest.fn();
jest.mock('../../api/stripe', () => ({
  reactivateSubscription: (customer: string, meta: { houses?: object }) =>
    mockReactivate(customer, meta),
  findLiveSubscriptionForUser: (...a: unknown[]) => mockFindLive(...a),
  // Reactivate looks for every live unrecorded subscription.
  findLiveSubscriptionsForUser: async (...a: unknown[]) => {
    const live = await mockFindLive(...a);
    return live ? [live] : [];
  },
  failedBeforeSubscription: () => false,
  // Which live subscription is a replacement is tested in api/reactivate.test.ts.
  isUnrecordedReplacement: (...a: unknown[]) => mockIsUnrecordedReplacement(...a),
  replacementMetadataFrom: (sub: { id: string; status: string }) => ({
    subscriptionId: sub.id,
    customerId: 'cus_1',
    status: sub.status,
    houseType: 'traditional',
    tier: 'professional',
    houses: {},
  }),
}));

// One stored user doc; getUser returns the copy read before it moved on.
let mockStored: Record<string, any>;
let mockStaleRead: Record<string, any>;
let mockFailRecordWrite = false;
const mockApplyUpdate = (data: Record<string, unknown>) => {
  if (mockFailRecordWrite && 'subscriptionMetadata' in data) throw new Error('ABORTED');
  for (const [key, value] of Object.entries(data)) {
    const [top, nested] = key.split('.');
    if (nested) mockStored[top] = { ...mockStored[top], [nested]: value };
    else mockStored[top] = value;
  }
};
jest.mock('../../api/firestore', () => ({
  userCollection: { doc: (id: string) => ({ id }) },
  stripUndefinedDeep: (v: unknown) => v,
  ratsFirestore: {
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: true, data: () => mockStored }),
        update: (_ref: unknown, data: Record<string, unknown>) => mockApplyUpdate(data),
      }),
  },
  getUser: jest.fn(async () => JSON.parse(JSON.stringify(mockStaleRead))),
  updateUser: jest.fn(async (_id: string, data: Record<string, unknown>) => mockApplyUpdate(data)),
  getHouse: jest.fn(),
  upsertSubscriptionDoc: jest.fn(),
}));
jest.mock('../../util/houseRoles', () => ({ isPrimaryOwner: async () => true }));
jest.mock('../../util/email', () => ({ sendEmail: jest.fn(), regroupEmail: 'x@y.z' }));
jest.mock('../../util/operatorHouses', () => ({ setOperatorHousesStatus: jest.fn() }));
jest.mock('../../util/salesSwitch', () => ({ isSalesOpen: async () => true }));
jest.mock('../../util/superAdminClaim', () => ({ grantPotentialSuperAdminClaim: jest.fn() }));
const mockPendingPaymentAction = jest.fn();
jest.mock('../../api/paymentAction', () => ({
  pendingPaymentAction: (...a: unknown[]) => mockPendingPaymentAction(...a),
}));

import { reactivateOperatorSubscription } from '../../callable/subscriptions';

const CANCELED = {
  subscriptionId: 'sub_old',
  customerId: 'cus_1',
  status: 'canceled',
  houseType: 'traditional',
  tier: 'professional',
  maxResidents: 20,
  maxProperties: 3,
};
const reactivate = () =>
  (reactivateOperatorSubscription as unknown as Function)({
    auth: { uid: 'op', token: { email: 'op@test.com' } },
    data: { user: { id: 'op', subscriptionMetadata: { ...CANCELED } } },
  });
const storeOperator = (status = 'canceled') => {
  mockStaleRead = { id: 'op', email: 'op@test.com', subscriptionMetadata: { ...CANCELED, status } };
  mockStored = JSON.parse(JSON.stringify(mockStaleRead));
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFailRecordWrite = false;
  mockReplacementStatus = 'active';
  mockFindLive.mockResolvedValue(null);
  mockIsUnrecordedReplacement.mockReturnValue(false);
  mockPendingPaymentAction.mockResolvedValue(null);
  process.env.TIER_BILLING_ENABLED = 'true';
  process.env.STRIPE_PRICE_TRAD_PROFESSIONAL = 'price_pro';
});
afterEach(() => {
  delete process.env.TIER_BILLING_ENABLED;
  delete process.env.STRIPE_PRICE_TRAD_PROFESSIONAL;
});

describe('Reactivate: a first payment that needs 3-D Secure', () => {
  it('records the incomplete replacement and hands the browser its payment step', async () => {
    storeOperator();
    mockReplacementStatus = 'incomplete';
    mockPendingPaymentAction.mockResolvedValue({ clientSecret: 'pi_1_secret_x' });

    const result = await reactivate();

    expect(mockPendingPaymentAction).toHaveBeenCalledWith('sub_new');
    expect(result.paymentAction).toEqual({ clientSecret: 'pi_1_secret_x' });
    // Recorded as any replacement is: the record names it, so neither checkout
    // nor another Reactivate can start a second subscription while it waits.
    expect(mockStored.subscriptionMetadata).toMatchObject({
      subscriptionId: 'sub_new',
      status: 'incomplete',
    });
    expect(mockStored.subscriptionMetadata.checkoutStartedAt).toBeUndefined();
    // Created once: the authentication finishes the existing payment.
    expect(mockReactivate).toHaveBeenCalledTimes(1);
  });

  it('returns no step when the incomplete payment needs none the browser can give (a decline)', async () => {
    storeOperator();
    mockReplacementStatus = 'incomplete';

    const result = await reactivate();

    expect(mockPendingPaymentAction).toHaveBeenCalledWith('sub_new');
    expect(result).not.toHaveProperty('paymentAction');
    expect(result.subscriptionMetadata.status).toBe('incomplete');
  });

  it('looks for no step when the replacement is live', async () => {
    storeOperator();

    const result = await reactivate();

    expect(mockPendingPaymentAction).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('paymentAction');
  });

  it("hands the browser the step for an earlier attempt's incomplete replacement it adopts", async () => {
    storeOperator();
    mockFindLive.mockResolvedValue({ id: 'sub_left', status: 'incomplete' });
    mockIsUnrecordedReplacement.mockReturnValue(true);
    mockPendingPaymentAction.mockResolvedValue({ clientSecret: 'pi_2_secret_y' });

    const result = await reactivate();

    expect(mockReactivate).not.toHaveBeenCalled();
    expect(mockPendingPaymentAction).toHaveBeenCalledWith('sub_left');
    expect(result.paymentAction).toEqual({ clientSecret: 'pi_2_secret_y' });
  });

  // Owner decision on #352 (M-B): a 3-D Secure restart never paid ends
  // incomplete_expired, and checkout refuses it (no second trial), so Reactivate
  // must take payment again, through the same step.
  it('restarts an incomplete_expired plan (an unpaid restart) and hands the browser the payment step again', async () => {
    storeOperator('incomplete_expired');
    mockReplacementStatus = 'incomplete';
    mockPendingPaymentAction.mockResolvedValue({ clientSecret: 'pi_3_secret_z' });

    const result = await reactivate();

    // reactivateSubscription: the stored customer, no trial.
    expect(mockReactivate).toHaveBeenCalledTimes(1);
    expect(mockReactivate.mock.calls[0][0]).toBe('cus_1');
    expect(result.paymentAction).toEqual({ clientSecret: 'pi_3_secret_z' });
    expect(mockStored.subscriptionMetadata).toMatchObject({ subscriptionId: 'sub_new', status: 'incomplete' });
  });
});
