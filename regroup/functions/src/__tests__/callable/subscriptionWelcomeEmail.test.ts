// createOperatorSubscription welcomes a new operator (util/operatorWelcomeEmail)
// once per successful first checkout: to the account's sign-in email, never the
// payload's; not on a refusal, a reversal or a retry; and a send that fails,
// throws or hangs never changes the checkout's result.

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
const mockLogger = { info: jest.fn(), error: jest.fn(), warn: jest.fn() };
jest.mock('firebase-functions', () => ({ logger: mockLogger }));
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
jest.mock('../../api/stripe', () => ({
  initializeTierCustomer: (...a: unknown[]) => mockInitializeTierCustomer(...a),
  discardOtherCheckoutCustomers: jest.fn(async () => 0),
  findLiveSubscriptionForUser: async () => null,
  failedBeforeSubscription: () => false,
}));

// One stored user doc. Updates apply top-level and dotted keys as Firestore does.
let mockStored: Record<string, any> | undefined;
const mockApplyUpdate = (data: Record<string, unknown>) => {
  if (!mockStored) return;
  for (const [key, value] of Object.entries(data)) {
    const [top, nested] = key.split('.');
    if (nested) mockStored[top] = { ...mockStored[top], [nested]: value };
    else mockStored[top] = value;
  }
};
const mockUpsertSubscriptionDoc = jest.fn();
jest.mock('../../api/firestore', () => ({
  userCollection: { doc: (id: string) => ({ id }) },
  ratsFirestore: {
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: mockStored !== undefined, data: () => mockStored }),
        update: (_ref: unknown, data: Record<string, unknown>) => mockApplyUpdate(data),
      }),
  },
  getUser: jest.fn(async () => mockStored),
  updateUser: jest.fn(),
  getHouse: jest.fn(),
  upsertSubscriptionDoc: (...a: unknown[]) => mockUpsertSubscriptionDoc(...a),
}));
// As the real writer: replaces the metadata, keeps the stored houses map.
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  writeOperatorSubscription: async (_uid: string, meta: object) => {
    const written = { ...meta, houses: mockStored?.subscriptionMetadata?.houses ?? {} };
    mockApplyUpdate({ subscriptionMetadata: written, potentialSuperAdmin: true });
    return written;
  },
}));
jest.mock('../../api/stripeDeletion', () => ({
  closeOperatorBilling: jest.fn(async () => undefined),
  subscriptionEnded: jest.fn(async () => false),
}));
const mockSendEmail = jest.fn();
jest.mock('../../util/email', () => ({
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
  regroupEmail: 'admin@regroup-app.com',
}));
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
  grantPotentialSuperAdminClaim: async () => true,
}));

import { createOperatorSubscription } from '../../callable/subscriptions';

const SIGN_IN_EMAIL = 'signin@test.com';
const PAYLOAD_EMAIL = 'payload@test.com';
const TRIAL_END = Date.UTC(2026, 11, 6, 18, 0, 0);

const checkout = (token: Record<string, unknown> | null = { email: SIGN_IN_EMAIL }) =>
  (createOperatorSubscription as unknown as Function)({
    auth: token === null ? { uid: 'user-1' } : { uid: 'user-1', token },
    data: {
      user: {
        id: 'user-1',
        email: PAYLOAD_EMAIL,
        subscriptionMetadata: { status: '', subscriptionId: '', customerId: '', houses: {} },
      },
      paymentMethod: 'pm_test',
      houseType: 'traditional',
      tier: 'starter',
    },
  });
const storeUser = (subscriptionMetadata?: object) => {
  mockStored = { id: 'user-1' };
  if (subscriptionMetadata) mockStored.subscriptionMetadata = { ...subscriptionMetadata };
};
// The admin notice always goes to admin@; the welcome is every other send.
const welcomes = () =>
  mockSendEmail.mock.calls.map((c) => c[0]).filter((e) => e.to !== 'admin@regroup-app.com');
const logged = () =>
  JSON.stringify([
    mockLogger.info.mock.calls,
    mockLogger.warn.mock.calls,
    mockLogger.error.mock.calls,
  ]);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.TIER_BILLING_ENABLED = 'true';
  process.env.STRIPE_PRICE_TRAD_STARTER = 'price_starter';
  mockInitializeTierCustomer.mockResolvedValue({
    customerId: 'cus_new',
    subscriptionId: 'sub_new',
    subscriptionItemId: 'si_new',
    status: 'trialing',
    currentPeriodEnd: TRIAL_END,
  });
  mockUpsertSubscriptionDoc.mockResolvedValue(undefined);
  mockSendEmail.mockResolvedValue(true);
  storeUser({ status: '', subscriptionId: '', customerId: '', houses: {} });
});
afterEach(() => {
  delete process.env.TIER_BILLING_ENABLED;
  delete process.env.STRIPE_PRICE_TRAD_STARTER;
});

describe('createOperatorSubscription welcomes a new operator', () => {
  it("sends one welcome to the account's sign-in email, never the payload's", async () => {
    await expect(checkout()).resolves.toMatchObject({
      subscriptionMetadata: expect.objectContaining({ subscriptionId: 'sub_new' }),
    });
    expect(welcomes()).toHaveLength(1);
    const [welcome] = welcomes();
    expect(welcome.to).toBe(SIGN_IN_EMAIL);
    expect(welcome.text).toContain('Traditional Starter');
    expect(welcome.text).toContain('December 6, 2026');
    expect(JSON.stringify(welcomes())).not.toContain(PAYLOAD_EMAIL);
  });

  it('welcomes an account that had no subscription record yet', async () => {
    storeUser(undefined);
    await checkout();
    expect(welcomes()).toHaveLength(1);
  });

  it('sends nothing when the checkout is refused', async () => {
    storeUser({ status: 'active', subscriptionId: 'sub_live', houses: {} });
    await expect(checkout()).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { reason: 'plan-exists' },
    });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('sends nothing when the checkout is reversed', async () => {
    mockUpsertSubscriptionDoc.mockRejectedValueOnce(new Error('firestore unavailable'));
    await expect(checkout()).rejects.toMatchObject({ code: 'internal' });
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('sends nothing when Stripe fails before the subscription exists', async () => {
    mockInitializeTierCustomer.mockRejectedValueOnce(new Error('card declined'));
    await expect(checkout()).rejects.toThrow('card declined');
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('welcomes once when the operator retries a checkout that succeeded', async () => {
    await checkout();
    await expect(checkout()).rejects.toMatchObject({ details: { reason: 'plan-exists' } });
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
    expect(welcomes()).toHaveLength(1);
  });

  it('does not welcome a returning operator (a canceled legacy plan checking out again)', async () => {
    storeUser({
      status: 'canceled',
      subscriptionId: 'sub_legacy',
      customerId: 'cus_old',
      houses: {},
    });
    await expect(checkout()).resolves.toMatchObject({
      subscriptionMetadata: expect.objectContaining({ subscriptionId: 'sub_new' }),
    });
    expect(welcomes()).toHaveLength(0);
  });

  it('does not welcome an operator whose earlier checkout never started (incomplete_expired)', async () => {
    storeUser({ status: 'incomplete_expired', subscriptionId: 'sub_dead', houses: {} });
    await expect(checkout()).resolves.toMatchObject({ claimGranted: true });
    expect(welcomes()).toHaveLength(0);
  });

  it('does not welcome an operator returning from a canceled plan no longer for sale', async () => {
    storeUser({
      status: 'canceled',
      subscriptionId: 'sub_network',
      houseType: 'oxford',
      tier: 'network',
      houses: {},
    });
    await expect(checkout()).resolves.toMatchObject({ claimGranted: true });
    expect(welcomes()).toHaveLength(0);
  });

  it('checks out without a welcome when the account has no sign-in email', async () => {
    await expect(checkout({})).resolves.toMatchObject({ claimGranted: true });
    expect(welcomes()).toHaveLength(0);
  });
});

describe('a failed welcome never changes the checkout', () => {
  // Reading auth.token.email at the call site threw for an auth with no token,
  // after the subscription was written: the read now happens inside the sender.
  it('succeeds for an auth with no token at all', async () => {
    await expect(checkout(null)).resolves.toMatchObject({ claimGranted: true });
    expect(welcomes()).toHaveLength(0);
  });

  const welcomeOnly = (impl: (e: { to: string }) => Promise<boolean>) =>
    mockSendEmail.mockImplementation(async (e: { to: string }) =>
      e.to === 'admin@regroup-app.com' ? true : impl(e),
    );

  it('succeeds when SendGrid refuses the welcome, and logs no address', async () => {
    welcomeOnly(async () => false);
    await expect(checkout()).resolves.toMatchObject({
      subscriptionMetadata: expect.objectContaining({ subscriptionId: 'sub_new' }),
      claimGranted: true,
    });
    expect(mockStored!.subscriptionMetadata.subscriptionId).toBe('sub_new');
    expect(logged()).not.toContain(SIGN_IN_EMAIL);
  });

  it('succeeds when the welcome send throws, and logs no address', async () => {
    welcomeOnly(async () => {
      throw new Error(`SendGrid rejected ${SIGN_IN_EMAIL}`);
    });
    await expect(checkout()).resolves.toMatchObject({ claimGranted: true });
    expect(mockStored!.subscriptionMetadata.subscriptionId).toBe('sub_new');
    expect(logged()).not.toContain(SIGN_IN_EMAIL);
  });

  it('returns in time when the welcome send hangs', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      welcomeOnly(() => new Promise<boolean>(() => undefined));
      const result = checkout();
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toMatchObject({ claimGranted: true });
      expect(mockLogger.error).toHaveBeenCalledWith(
        'operator_welcome.timed_out',
        expect.objectContaining({ userId: 'user-1' }),
      );
    } finally {
      jest.useRealTimers();
    }
  });
});
