// createOperatorSubscription refuses to start a second Stripe subscription for
// an account that already has one (launch item M9: a signed-in existing account
// can now reach web checkout, and the callable can be called directly). The
// guard reads the STORED user record; the client's subscriptionMetadata is
// never trusted. See util/checkoutGuard.ts.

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
// No subscription in Stripe that the record doesn't show (subscriptionCheckoutStripe.test.ts).
const mockFindLive = jest.fn();
jest.mock('../../api/stripe', () => ({
  initializeTierCustomer: (...a: unknown[]) => mockInitializeTierCustomer(...a),
  discardOtherCheckoutCustomers: jest.fn(async () => 0),
  findLiveSubscriptionForUser: (...a: unknown[]) => mockFindLive(...a),
  failedBeforeSubscription: (e: { beforeSubscription?: boolean } | null) => !!e?.beforeSubscription,
}));

// One stored user doc, read and written through the guard's transaction.
let mockStored: Record<string, any> | undefined;
const mockTxUpdate = jest.fn((_ref: unknown, data: Record<string, unknown>) => {
  if (mockStored && 'subscriptionMetadata' in data) {
    mockStored.subscriptionMetadata = data.subscriptionMetadata;
  }
  if (mockStored && 'subscriptionMetadata.checkoutStartedAt' in data) {
    mockStored.subscriptionMetadata = {
      ...mockStored.subscriptionMetadata,
      checkoutStartedAt: data['subscriptionMetadata.checkoutStartedAt'],
    };
  }
});
const mockUpsertSubscriptionDoc = jest.fn();
jest.mock('../../api/firestore', () => ({
  userCollection: { doc: (id: string) => ({ id }) },
  ratsFirestore: {
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async () => ({ exists: mockStored !== undefined, data: () => mockStored }),
        update: (ref: unknown, data: Record<string, unknown>) => mockTxUpdate(ref, data),
      }),
  },
  getUser: jest.fn(async () => mockStored),
  updateUser: jest.fn(),
  getHouse: jest.fn(),
  upsertSubscriptionDoc: (...a: unknown[]) => mockUpsertSubscriptionDoc(...a),
}));
const mockWriteOperatorSubscription = jest.fn(async (_uid: string, meta: object) => ({
  ...meta,
  houses: {},
}));
jest.mock('../../util/operatorSubscriptionWrite', () => ({
  writeOperatorSubscription: (uid: string, meta: object) =>
    mockWriteOperatorSubscription(uid, meta),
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
const mockGrantClaim = jest.fn().mockResolvedValue(true);
jest.mock('../../util/superAdminClaim', () => ({
  grantPotentialSuperAdminClaim: (...a: unknown[]) => mockGrantClaim(...a),
}));

import { createOperatorSubscription } from '../../callable/subscriptions';
import {
  assertCheckoutHeld,
  CALLABLE_TIMEOUT_MS,
  CHECKOUT_LOCK_MS,
  CHECKOUT_REFUSAL_MESSAGES,
  releaseCheckout,
} from '../../util/checkoutGuard';

const NEVER_SUBSCRIBED = { status: '', subscriptionId: '', customerId: '', houses: {} };
const checkout = (clientMeta: object = NEVER_SUBSCRIBED) =>
  (createOperatorSubscription as unknown as Function)({
    auth: { uid: 'user-1' },
    data: {
      user: { id: 'user-1', email: 'op@test.com', subscriptionMetadata: clientMeta },
      paymentMethod: 'pm_test',
      houseType: 'traditional',
      tier: 'starter',
    },
  });
const storeUser = (subscriptionMetadata: object, extra: object = {}) => {
  mockStored = { id: 'user-1', ...extra, subscriptionMetadata: { ...subscriptionMetadata } };
};
const refusedWith = async (reason: string) => {
  const error = await checkout().catch((e: unknown) => e);
  expect(error).toMatchObject({
    code: 'failed-precondition',
    message: CHECKOUT_REFUSAL_MESSAGES[reason as keyof typeof CHECKOUT_REFUSAL_MESSAGES],
    details: { reason },
  });
  // Refused before Stripe: no customer, no subscription, nothing written.
  expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  expect(mockWriteOperatorSubscription).not.toHaveBeenCalled();
  expect(mockUpsertSubscriptionDoc).not.toHaveBeenCalled();
  expect(mockGrantClaim).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockFindLive.mockResolvedValue(null);
  mockStored = undefined;
  process.env.TIER_BILLING_ENABLED = 'true';
  process.env.STRIPE_PRICE_TRAD_STARTER = 'price_starter';
  mockInitializeTierCustomer.mockResolvedValue({
    customerId: 'cus_new',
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

describe('createOperatorSubscription refuses an account that already has a plan', () => {
  it.each([
    'active',
    'trialing',
    'cancelling',
    'past_due',
    'unpaid',
    'incomplete',
    'pending',
    'paused',
  ])('refuses status %s with a subscription, before Stripe', async (status) => {
    storeUser({ status, subscriptionId: 'sub_live', customerId: 'cus_live', tier: 'starter' });
    await refusedWith('plan-exists');
  });

  it('refuses a stored subscription id even when the status is empty', async () => {
    storeUser({ status: '', subscriptionId: 'sub_live', customerId: 'cus_live' });
    await refusedWith('plan-exists');
  });

  it('refuses a live status with no subscription id (a broken record)', async () => {
    storeUser({ status: 'active', subscriptionId: '' });
    await refusedWith('plan-exists');
  });

  // Owner decision on #352 (M-B): an unpaid 3-D Secure restart ends
  // incomplete_expired; a new checkout would be a second free trial.
  it('refuses an incomplete_expired tier plan (an unpaid restart), pointing to Reactivate', async () => {
    storeUser({ status: 'incomplete_expired', subscriptionId: 'sub_x', tier: 'starter', houseType: 'traditional' });
    await refusedWith('plan-ended');
    const error = await checkout().catch((e: unknown) => e);
    expect((error as Error).message).toMatch(/Reactivate/);
  });

  it('refuses a canceled tier plan, pointing to Reactivate, so signup is no second trial', async () => {
    storeUser({ status: 'canceled', subscriptionId: 'sub_old', tier: 'starter', houseType: 'traditional' });
    await refusedWith('plan-ended');
  });

  it("trusts the stored record, not the client's metadata (a direct callable call)", async () => {
    storeUser({ status: 'trialing', subscriptionId: 'sub_live', tier: 'starter' });
    const error = await checkout(NEVER_SUBSCRIBED).catch((e: unknown) => e);
    expect(error).toMatchObject({ details: { reason: 'plan-exists' } });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it('refuses an account with no user record', async () => {
    mockStored = undefined;
    await refusedWith('no-account');
  });

  it('refuses a resident account, which the app could never route to the plan', async () => {
    storeUser(NEVER_SUBSCRIBED, { isGuest: true, houseId: 'h1' });
    await refusedWith('not-operator-account');
  });

  it('refuses a house staff account (admin, not owner)', async () => {
    storeUser(NEVER_SUBSCRIBED, { isAdmin: true, isSuperAdmin: false });
    await refusedWith('not-operator-account');
  });

  it('refuses while another checkout for the account holds the lock', async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: Date.now() - 1000 });
    await refusedWith('checkout-in-progress');
  });
});

// D1a: the users doc's isGuest/isAdmin/isSuperAdmin are client-writable, so a
// resident could clear them; the live claims can't be cleared from the client.
describe('createOperatorSubscription decides the role from the live claims too', () => {
  it('refuses a resident who cleared the doc flags but holds a guest claim', async () => {
    storeUser(NEVER_SUBSCRIBED, { isGuest: false, isAdmin: false, houseId: '' });
    mockLiveClaims.mockResolvedValueOnce({ guest: { h1: true }, admin: {}, superAdmin: {} });
    await refusedWith('not-operator-account');
    expect(mockLiveClaims).toHaveBeenCalledWith('user-1');
  });

  it('refuses a legacy array-shaped guest claim', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockLiveClaims.mockResolvedValueOnce({ guest: ['h1'] });
    await refusedWith('not-operator-account');
  });

  it('refuses staff (an admin claim with no superAdmin claim) whose doc flags are cleared', async () => {
    storeUser(NEVER_SUBSCRIBED, { isAdmin: false, isSuperAdmin: true });
    mockLiveClaims.mockResolvedValueOnce({ admin: { h1: true }, superAdmin: {} });
    await refusedWith('not-operator-account');
  });

  it('does not take the lock when the claims cannot be read', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockLiveClaims.mockRejectedValueOnce(new Error('auth unavailable'));
    await expect(checkout()).rejects.toThrow('auth unavailable');
    expect(mockTxUpdate).not.toHaveBeenCalled();
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it('checks out an owner of a house (admin and superAdmin claims) with no plan', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockLiveClaims.mockResolvedValueOnce({ admin: { h1: true }, superAdmin: { h1: true } });
    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });

  it('checks out an account whose claims name no house (a discharged resident)', async () => {
    storeUser(NEVER_SUBSCRIBED);
    mockLiveClaims.mockResolvedValueOnce({ guest: {}, admin: {}, superAdmin: {} });
    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });
});

describe('createOperatorSubscription allows an account with no live plan', () => {
  it('checks out an existing account that never subscribed', async () => {
    storeUser(NEVER_SUBSCRIBED, { potentialSuperAdmin: true });
    await expect(checkout()).resolves.toMatchObject({ claimGranted: true });
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
    expect(mockWriteOperatorSubscription).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ subscriptionId: 'sub_new' }),
    );
  });

  it("checks out an incomplete_expired plan Reactivate can't restart (tier no longer for sale)", async () => {
    storeUser({ status: 'incomplete_expired', subscriptionId: 'sub_x', tier: 'network', houseType: 'oxford' });
    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });

  it('checks out a canceled plan whose tier is no longer for sale (Oxford Network)', async () => {
    storeUser({ status: 'canceled', subscriptionId: 'sub_x', tier: 'network', houseType: 'oxford' });
    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });

  it('checks out a canceled legacy plan with no tier, which Reactivate refuses', async () => {
    storeUser({ status: 'canceled', subscriptionId: 'sub_legacy', customerId: 'cus_legacy' });
    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });

  it("takes over a lock older than the lock's lifetime (a crashed checkout)", async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: Date.now() - 10 * 60 * 1000 });
    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });

  it('locks before Stripe and frees the lock when Stripe fails, so a retry runs at once', async () => {
    storeUser(NEVER_SUBSCRIBED);
    // Thrown before any subscription could exist (api/stripe marks these).
    mockInitializeTierCustomer.mockRejectedValueOnce(
      Object.assign(new Error('card_declined'), { beforeSubscription: true }),
    );
    await expect(checkout()).rejects.toThrow('card_declined');
    expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBe(0);

    await checkout();
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(2);
  });

  it('a concurrent second checkout is refused while the first holds the lock', async () => {
    storeUser(NEVER_SUBSCRIBED);
    let finishStripe: (v: unknown) => void = () => undefined;
    mockInitializeTierCustomer.mockImplementationOnce(
      () => new Promise((resolve) => (finishStripe = resolve)),
    );
    const first = checkout();
    await new Promise((r) => setImmediate(r));
    const second = await checkout().catch((e: unknown) => e);
    expect(second).toMatchObject({ details: { reason: 'checkout-in-progress' } });
    finishStripe({ customerId: 'cus_new', subscriptionId: 'sub_new', status: 'trialing' });
    await first;
    expect(mockInitializeTierCustomer).toHaveBeenCalledTimes(1);
  });
});

describe("releaseCheckout", () => {
  it("frees only its own lock, never one a later checkout took", async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: 222 });
    await releaseCheckout({ uid: "user-1", startedAt: 111 });
    expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBe(222);
    await releaseCheckout({ uid: "user-1", startedAt: 222 });
    expect(mockStored?.subscriptionMetadata.checkoutStartedAt).toBe(0);
  });
});

// A subscription create under the lock (api/stripe lockedCreate) starts at
// most LOCKED_CREATE_START_MS after the lock was taken, and its one bounded try
// ends before the callable times out (past it Cloud Run throttles the CPU, so a
// create could go out late) and so long before a retry can take the lock over.
it("bounds a locked subscription create inside the callable and the lock", () => {
  const { LOCKED_CREATE_TIMEOUT_MS } = jest.requireActual("../../api/stripe");
  const { LOCKED_CREATE_START_MS } = jest.requireActual("../../util/checkoutTiming");
  expect(LOCKED_CREATE_START_MS + LOCKED_CREATE_TIMEOUT_MS).toBeLessThan(CALLABLE_TIMEOUT_MS);
  expect(CALLABLE_TIMEOUT_MS).toBeLessThan(CHECKOUT_LOCK_MS);
});

// Run just before Stripe creates the subscription; it admits a create only
// while that create can end inside the callable (35 s after the lock).
describe("assertCheckoutHeld", () => {
  const claim = { uid: "user-1", startedAt: 111_000 };

  it("passes while this checkout holds its lock, early enough for its create", async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: 111_000 });
    await expect(assertCheckoutHeld(claim, 111_000 + 34_000)).resolves.toBeUndefined();
  });

  it("refuses once a later checkout has taken the lock", async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: 222_000 });
    await expect(assertCheckoutHeld(claim, 112_000)).rejects.toMatchObject({ code: "aborted" });
  });

  it("refuses past the callable's timeout, though the lock is still its own", async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: 111_000 });
    await expect(assertCheckoutHeld(claim, 111_000 + 60_000)).rejects.toMatchObject({
      code: "aborted",
    });
  });

  // A create that passed at 59 s could still be in flight when the callable
  // times out and its CPU is throttled.
  it("refuses a create too late to end inside the callable", async () => {
    storeUser({ ...NEVER_SUBSCRIBED, checkoutStartedAt: 111_000 });
    await expect(assertCheckoutHeld(claim, 111_000 + 35_000)).rejects.toMatchObject({
      code: "aborted",
    });
  });
});
