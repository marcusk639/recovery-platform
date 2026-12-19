// src/__tests__/callable/subscriptions.test.ts

// Full manual mock — do NOT use jest.requireActual for firebase-functions/v2/https
// because that module pulls in native crypto bindings (buffer-equal-constant-time)
// that crash in Node test environments.
class HttpsError extends Error {
  code: string;
  details?: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
    this.name = "HttpsError";
  }
}

jest.mock("firebase-functions/v2/https", () => ({
  onCall: (_optsOrHandler: any, handler?: Function) =>
    typeof _optsOrHandler === "function" ? _optsOrHandler : handler,
  HttpsError,
}));

jest.mock("firebase-functions", () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
}));

jest.mock("firebase-functions/params", () => ({
  defineSecret: jest.fn((name: string) => ({ name })),
}));

jest.mock("stripe", () => {
  return jest.fn().mockImplementation(() => ({}));
});

jest.mock("lodash/isNil", () => jest.fn((v: any) => v == null));

const mockInitializeCustomer = jest.fn();
const mockInitializeTierCustomer = jest.fn();
const mockUpdateSubscriptionItem = jest.fn();
const mockGetSubscriptionItem = jest.fn();
const mockRetrievePaymentMethod = jest.fn();
const mockUpdatePaymentMethod = jest.fn();
const mockCancelSubscription = jest.fn();
const mockReactivateSubscription = jest.fn();
const mockMapSubscriptionToMetadata = jest.fn();
const mockUncancelSubscription = jest.fn();

const mockStripeSubscriptionsUpdate = jest.fn().mockResolvedValue({});
const mockApplyBundleDiscountToSubscription = jest
  .fn()
  .mockResolvedValue(undefined);

jest.mock("../../api/stripe", () => ({
  initializeCustomer: mockInitializeCustomer,
  initializeTierCustomer: mockInitializeTierCustomer,
  discardOtherCheckoutCustomers: jest.fn(async () => 0),
  // Checkout's Stripe-side checks: no unrecorded subscription here
  // (covered in subscriptionCheckoutStripe.test.ts).
  findLiveSubscriptionForUser: async () => null,
  findLiveSubscriptionsForUser: async () => [],
  failedBeforeSubscription: () => false,
  updateSubscriptionItem: mockUpdateSubscriptionItem,
  getSubscriptionItem: mockGetSubscriptionItem,
  retrievePaymentMethod: mockRetrievePaymentMethod,
  updatePaymentMethod: mockUpdatePaymentMethod,
  cancelSubscription: mockCancelSubscription,
  reactivateSubscription: mockReactivateSubscription,
  mapSubscriptionToMetadata: mockMapSubscriptionToMetadata,
  uncancelSubscription: mockUncancelSubscription,
  applyBundleDiscountToSubscription: (...args: any[]) =>
    mockApplyBundleDiscountToSubscription(...args),
  stripe: {
    subscriptions: {
      update: (...args: any[]) => mockStripeSubscriptionsUpdate(...args),
    },
  },
}));

const mockGetUser = jest.fn();
const mockUpdateUser = jest.fn();
const mockGetHousesByAttributes = jest.fn();
// Default: every house is owned by the test caller ("user-1").
const mockGetHouse = jest.fn(async (id: string) => ({ id, ownerId: "user-1" }));
const mockUpsertSubscriptionDoc = jest.fn();

// The checkout guard's transaction reads the user through mockGetUser, so each
// test's mocked Firestore user is what the guard decides on.
const mockTxUpdate = jest.fn();
jest.mock("../../api/firestore", () => ({
  userCollection: { doc: (id: string) => ({ id }) },
  ratsFirestore: {
    runTransaction: async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        get: async (ref: { id: string }) => {
          const stored = await mockGetUser(ref.id);
          return { exists: stored != null, data: () => stored };
        },
        update: (...args: unknown[]) => mockTxUpdate(...args),
      }),
  },
  getUser: mockGetUser,
  updateUser: mockUpdateUser,
  getHousesByAttributes: mockGetHousesByAttributes,
  getHouse: (id: string) => mockGetHouse(id),
  upsertSubscriptionDoc: mockUpsertSubscriptionDoc,
  app: {},
}));

// The houses-preserving transaction is tested in util/operatorSubscriptionWrite.test.ts.
// Here it is a spy that also records the write on mockUpdateUser (so existing
// write assertions hold) and returns a sentinel houses map: a path that went
// back to a plain updateUser would skip the spy and lose the sentinel.
const KEPT_HOUSES = { "kept-house": { numberOfGuests: 1 } };
const mockWriteOperatorSubscription = jest.fn(async (uid: string, meta: object) => {
  await mockUpdateUser(uid, { subscriptionMetadata: meta });
  return { ...meta, houses: KEPT_HOUSES };
});
// The primary owner record (util/houseRoles) is written by createHouses with
// the house; here it mirrors the mocked house's owner.
jest.mock("../../util/houseRoles", () => ({
  isPrimaryOwner: async (id: string, uid: string) => {
    const h = await mockGetHouse(id);
    return !!h && h.ownerId === uid;
  },
}));

// The field-only writes are tested in subscriptionMetadataWrites.test.ts. Here
// they apply to the mocked user and record the result on mockUpdateUser, so
// these tests keep asserting what the record becomes.
type MockHouses = Record<string, { numberOfGuests: number }>;
type MockChange = (houses: MockHouses, meta: Record<string, any>) => MockHouses;
const mockChangeSubscriptionHouses = jest.fn(async (uid: string, change: MockChange) => {
  const meta = (await mockGetUser(uid))?.subscriptionMetadata ?? {};
  const houses = change(meta.houses ?? {}, meta);
  await mockUpdateUser(uid, { subscriptionMetadata: { ...meta, houses } });
  return { ...meta, houses };
});
const mockSetSubscriptionStatus = jest.fn(async (uid: string, _sub: string, status: string) => {
  const meta = (await mockGetUser(uid))?.subscriptionMetadata ?? {};
  const subscriptionMetadata = { ...meta, status };
  await mockUpdateUser(uid, { subscriptionMetadata });
  return { written: true, subscriptionMetadata };
});
// Reactivate's replacement, also recorded on mockUpdateUser. Like the real one
// it keeps the stored houses map and writes the house statuses with the record
// (subscriptionReactivateReplacement.test.ts, subscriptionFieldWrites.test.ts).
const mockWriteReplacementSubscription = jest.fn(async (uid: string, meta: { status?: string }) => {
  const houses = (await mockGetUser(uid))?.subscriptionMetadata?.houses ?? {};
  const written = { ...meta, houses };
  await mockSetOperatorHousesStatus(uid, meta.status);
  await mockUpdateUser(uid, { subscriptionMetadata: written });
  return written;
});
jest.mock("../../util/operatorSubscriptionWrite", () => ({
  writeOperatorSubscription: (uid: string, meta: object) =>
    mockWriteOperatorSubscription(uid, meta),
  changeSubscriptionHouses: (uid: string, change: MockChange) =>
    mockChangeSubscriptionHouses(uid, change),
  setSubscriptionStatus: (uid: string, sub: string, status: string) =>
    mockSetSubscriptionStatus(uid, sub, status),
  writeReplacementSubscription: (uid: string, meta: object) =>
    mockWriteReplacementSubscription(uid, meta),
}));

jest.mock("../../util/email", () => ({
  sendEmail: jest.fn(),
  regroupEmail: "admin@regroup-app.com",
}));

const mockCloseOperatorBilling = jest.fn().mockResolvedValue(undefined);
jest.mock("../../api/stripeDeletion", () => ({
  closeOperatorBilling: (...args: unknown[]) => mockCloseOperatorBilling(...args),
}));

const mockSetOperatorHousesStatus = jest.fn().mockResolvedValue(1);
jest.mock("../../util/operatorHouses", () => ({
  setOperatorHousesStatus: (...args: unknown[]) => mockSetOperatorHousesStatus(...args),
}));

// The sales-open switch: open here unless a test closes it.
const mockIsSalesOpen = jest.fn().mockResolvedValue(true);
jest.mock("../../util/salesSwitch", () => ({
  isSalesOpen: () => mockIsSalesOpen(),
}));
const mockGrantPotentialSuperAdminClaim = jest.fn().mockResolvedValue(true);
jest.mock("../../util/superAdminClaim", () => ({
  grantPotentialSuperAdminClaim: (...args: any[]) =>
    mockGrantPotentialSuperAdminClaim(...args),
}));

// The account"s live custom claims, which checkoutGuard reads (D1a); none by default.
const mockLiveClaims = jest.fn(async (_uid: string): Promise<Record<string, unknown>> => ({}));
jest.mock("../../util/houseRoleStore", () => ({
  ...jest.requireActual("../../util/houseRoleStore"),
  liveClaims: (uid: string) => mockLiveClaims(uid),
}));

jest.mock("firebase-admin", () => ({
  firestore: Object.assign(
    jest.fn(() => ({})),
    {
      FieldValue: {
        arrayUnion: jest.fn((v: any) => v),
        arrayRemove: jest.fn((v: any) => v),
      },
    },
  ),
}));

import {
  createOperatorSubscription,
  reactivateOperatorSubscription,
  cancelUserSubscription,
  updateSubscriptionGuests,
  updateSubscriptionHouses,
  applyBundleDiscount,
  sendConfirmationEmail,
} from "../../callable/subscriptions";

const fakeAuth = { uid: "user-1" };
const call = (fn: unknown, data: unknown, auth: object = fakeAuth) =>
  (fn as Function)({ data, auth });

const fakeUser = {
  id: "user-1",
  email: "user@test.com",
  subscriptionMetadata: {
    customerId: "cus_fake",
    subscriptionId: "sub_fake",
    items: { houseItemId: "si_house", guestItemId: "si_guest" },
    houses: { "house-1": { numberOfGuests: 2 } },
    status: "active",
  },
};

// The stored record createOperatorSubscription's checkout guard reads
// (util/checkoutGuard). A new checkout is for an account that never had a
// plan; fakeUser, with a live subscription, is refused.
const freshUser = {
  id: "user-1",
  email: "user@test.com",
  subscriptionMetadata: {
    customerId: "",
    subscriptionId: "",
    items: { houseItemId: "", guestItemId: "" },
    houses: {},
    status: "",
  },
};
// A canceled legacy (tier-less) plan: Reactivate refuses it, so checkout is
// the way back, and the houses it recorded must survive the new subscription.
const canceledLegacyUserWithHouses = {
  ...fakeUser,
  subscriptionMetadata: { ...fakeUser.subscriptionMetadata, status: "canceled" },
};

const fakeUserWith2Houses = {
  ...fakeUser,
  subscriptionMetadata: {
    ...fakeUser.subscriptionMetadata,
    subscriptionId: "sub_fake",
    houses: {
      "house-1": { numberOfGuests: 2 },
      "house-2": { numberOfGuests: 1 },
    },
  },
};
const fakeUserWith3Houses = {
  ...fakeUser,
  subscriptionMetadata: {
    ...fakeUser.subscriptionMetadata,
    subscriptionId: "sub_fake",
    houses: {
      "house-1": { numberOfGuests: 2 },
      "house-2": { numberOfGuests: 1 },
      "house-3": { numberOfGuests: 0 },
    },
  },
};
const fakeUserWith5Houses = {
  ...fakeUser,
  subscriptionMetadata: {
    ...fakeUser.subscriptionMetadata,
    subscriptionId: "sub_fake",
    houses: {
      "house-1": { numberOfGuests: 2 },
      "house-2": { numberOfGuests: 1 },
      "house-3": { numberOfGuests: 0 },
      "house-4": { numberOfGuests: 3 },
      "house-5": { numberOfGuests: 1 },
    },
  },
};

beforeEach(() => jest.clearAllMocks());

describe("createOperatorSubscription", () => {
  beforeEach(() => {
    process.env.STRIPE_PRICE_TRAD_PROFESSIONAL = "price_test_pro_existing";
    process.env.TIER_BILLING_ENABLED = "true";
  });
  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_PROFESSIONAL;
    delete process.env.TIER_BILLING_ENABLED;
  });

  it("initializes customer with email and payment method", async () => {
    const fakeMeta = {
      customerId: "cus_new",
      subscriptionId: "sub_new",
      houses: {},
      items: { houseItemId: "", guestItemId: "" },
      currentPeriodEnd: Date.now() + 1000000,
    };
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue(fakeMeta);
    mockUpdateUser.mockResolvedValue(undefined);

    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "professional",
    });

    expect(mockInitializeTierCustomer).toHaveBeenCalledWith(
      fakeUser.email,
      "pm_test",
      "traditional",
      "professional",
      fakeUser.id,
      "month",
      expect.objectContaining({ key: expect.any(String) }),
      undefined, // no 3-D Secure SetupIntent: a first call
    );
  });

  it("rejects checkout for a not-for-sale tier (Oxford Network, P-8)", async () => {
    mockGetUser.mockResolvedValue(freshUser);
    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "oxford",
        tier: "network",
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(mockInitializeCustomer).not.toHaveBeenCalled();
  });

  it("builds the requested plan, never the legacy Oxford shape from Firestore's oxfordEnabled", async () => {
    // Security: billing tier must be server-authoritative (Firestore), not client-supplied.
    const oxfordFirestoreUser = {
      ...freshUser,
      subscriptionMetadata: {
        ...freshUser.subscriptionMetadata,
        oxfordEnabled: true,
      },
    };
    const fakeMeta = {
      customerId: "cus_oxford",
      subscriptionId: "sub_oxford",
      houses: {},
      items: { houseItemId: "", guestItemId: "" },
      currentPeriodEnd: Date.now() + 1000000,
      oxfordEnabled: true,
    };
    mockGetUser.mockResolvedValue(oxfordFirestoreUser);
    mockInitializeTierCustomer.mockResolvedValue(fakeMeta);
    mockUpdateUser.mockResolvedValue(undefined);

    // Request payload does NOT include oxfordEnabled — Firestore is the source of truth.
    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_oxford",
      houseType: "traditional",
      tier: "professional",
    });

    expect(mockInitializeCustomer).not.toHaveBeenCalled();
    expect(mockInitializeTierCustomer).toHaveBeenCalledWith(
      fakeUser.email,
      "pm_oxford",
      "traditional",
      "professional",
      fakeUser.id,
      "month",
      expect.objectContaining({ key: expect.any(String) }),
      undefined, // no 3-D Secure SetupIntent: a first call
    );
  });

  it("updates user subscription metadata using the status Stripe returns (B9)", async () => {
    // B9: status must come from Stripe, not be hardcoded to 'active'.
    // Stripe often returns 'trialing' for new subscriptions.
    const fakeMeta = {
      customerId: "cus_new",
      subscriptionId: "sub_new",
      houses: {},
      items: { houseItemId: "", guestItemId: "" },
      currentPeriodEnd: Date.now() + 1000000,
      status: "trialing",
    };
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue(fakeMeta);
    mockUpdateUser.mockResolvedValue(undefined);

    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "professional",
    });

    expect(mockUpdateUser).toHaveBeenCalledWith(
      fakeUser.id,
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({
          status: "trialing", // from Stripe, not hardcoded 'active'
          lastUpdatedAt: expect.any(String),
        }),
      }),
    );
  });

  it("returns user with updated subscription metadata", async () => {
    const fakeMeta = {
      customerId: "cus_new",
      subscriptionId: "sub_new",
      houses: {},
      items: { houseItemId: "", guestItemId: "" },
      currentPeriodEnd: Date.now() + 1000000,
    };
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue(fakeMeta);
    mockUpdateUser.mockResolvedValue(undefined);

    const result = await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "professional",
    });

    expect(result).toMatchObject({
      id: fakeUser.id,
      subscriptionMetadata: fakeMeta,
    });
  });

  it("seeds a subscriptions collection doc so webhook handlers can find the sub", async () => {
    // The subscriptions collection is read by 5 webhook paths but otherwise
    // written by nothing; seeding it here is what makes subscription.updated /
    // .deleted / invoice.* handlers resolve the sub instead of early-returning.
    const periodEnd = Date.now() + 1000000;
    const fakeMeta = {
      customerId: "cus_new",
      subscriptionId: "sub_new",
      houses: {},
      items: { houseItemId: "", guestItemId: "" },
      currentPeriodEnd: periodEnd,
      status: "active",
    };
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue(fakeMeta);
    mockUpdateUser.mockResolvedValue(undefined);

    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "professional",
    });

    expect(mockUpsertSubscriptionDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeSubscriptionId: "sub_new",
        stripeCustomerId: "cus_new",
        status: "active",
        planId: "price_test_pro_existing",
        userId: fakeUser.id,
        currentPeriodEnd: new Date(periodEnd).toISOString(),
        guestCount: 0,
      }),
    );
  });
});

describe("createOperatorSubscription — potentialSuperAdmin claim grant (W7)", () => {
  beforeEach(() => {
    process.env.STRIPE_PRICE_TRAD_PROFESSIONAL = "price_test_pro_existing";
  });
  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_PROFESSIONAL;
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("does not grant the claim when checkout is refused because tier billing is off", async () => {
    delete process.env.TIER_BILLING_ENABLED;
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "professional",
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });

    expect(mockInitializeCustomer).not.toHaveBeenCalled();
    expect(mockGrantPotentialSuperAdminClaim).not.toHaveBeenCalled();
  });

  it("grants the claim after a successful tier-billing subscription and reports it in the response", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      subscriptionItemId: "si_tier",
      status: "trialing",
      houseType: "traditional",
      tier: "starter",
    });
    mockUpdateUser.mockResolvedValue(undefined);
    mockGrantPotentialSuperAdminClaim.mockResolvedValue(true);

    const result = await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "starter",
    });

    expect(mockGrantPotentialSuperAdminClaim).toHaveBeenCalledWith(
      fakeUser.id,
    );
    expect(result).toMatchObject({ claimGranted: true });
  });

  it("writes a tier subscription through writeOperatorSubscription and returns the kept houses map", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockGetUser.mockResolvedValue(canceledLegacyUserWithHouses);
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      status: "trialing",
      tier: "starter",
    });
    const result = await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "starter",
    });
    expect(mockWriteOperatorSubscription).toHaveBeenCalledWith(
      fakeUser.id,
      expect.objectContaining({ subscriptionId: "sub_tier", tier: "starter" }),
    );
    expect(result.subscriptionMetadata.houses).toEqual(KEPT_HOUSES);
  });

  it("a checkout refused because tier billing is off writes no subscription", async () => {
    delete process.env.TIER_BILLING_ENABLED;
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "professional",
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });

    expect(mockWriteOperatorSubscription).not.toHaveBeenCalled();
    expect(mockUpsertSubscriptionDoc).not.toHaveBeenCalled();
  });

  it("does not grant a claim when subscription creation is rejected before Stripe is called", async () => {
    // Tier billing on, so the refusal is the not-for-sale tier, not billing off.
    process.env.TIER_BILLING_ENABLED = "true";
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "oxford",
        tier: "network",
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });

    expect(mockGrantPotentialSuperAdminClaim).not.toHaveBeenCalled();
  });

  it("does not grant a claim when the Stripe call itself throws", async () => {
    mockGetUser.mockResolvedValue(freshUser);
    process.env.TIER_BILLING_ENABLED = "true";
    mockInitializeTierCustomer.mockRejectedValue(new Error("card_declined"));

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "professional",
      }),
    ).rejects.toThrow("card_declined");

    expect(mockGrantPotentialSuperAdminClaim).not.toHaveBeenCalled();
  });

  it("does not fail the callable when the claim grant reports false, and surfaces claimGranted: false", async () => {
    mockGetUser.mockResolvedValue(freshUser);
    process.env.TIER_BILLING_ENABLED = "true";
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_new",
      subscriptionId: "sub_new",
      items: { houseItemId: "si_house", guestItemId: "si_guest" },
      status: "active",
    });
    mockUpdateUser.mockResolvedValue(undefined);
    mockGrantPotentialSuperAdminClaim.mockResolvedValue(false);

    const result = await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "professional",
    });

    expect(result).toMatchObject({ claimGranted: false });
  });
});

describe("cancelUserSubscription", () => {
  it("calls cancelSubscription with the subscriptionId from data", async () => {
    mockGetUser.mockResolvedValue(fakeUser);
    mockCancelSubscription.mockResolvedValue({ status: "active", cancel_at_period_end: true });
    mockUpdateUser.mockResolvedValue(undefined);

    await call(cancelUserSubscription, {
      user: fakeUser,
      subscriptionId: "sub_fake",
    });

    expect(mockCancelSubscription).toHaveBeenCalledWith("sub_fake");
  });

  it("updates user with cancelling status after cancellation", async () => {
    mockGetUser.mockResolvedValue(fakeUser);
    mockCancelSubscription.mockResolvedValue({ status: "active", cancel_at_period_end: true });
    mockUpdateUser.mockResolvedValue(undefined);

    await call(cancelUserSubscription, {
      user: fakeUser,
      subscriptionId: "sub_fake",
    });

    expect(mockUpdateUser).toHaveBeenCalledWith(
      fakeUser.id,
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({ status: "cancelling" }),
      }),
    );
  });

  it("returns user with cancelling status", async () => {
    mockGetUser.mockResolvedValue(fakeUser);
    mockCancelSubscription.mockResolvedValue({ status: "active", cancel_at_period_end: true });
    mockUpdateUser.mockResolvedValue(undefined);

    const result = await call(cancelUserSubscription, {
      user: fakeUser,
      subscriptionId: "sub_fake",
    });

    expect(result).toMatchObject({
      id: fakeUser.id,
      subscriptionMetadata: expect.objectContaining({ status: "cancelling" }),
    });
  });

  it("rejects cancellation of a subscription the caller does not own", async () => {
    mockGetUser.mockResolvedValue(fakeUser);

    await expect(
      call(cancelUserSubscription, {
        user: fakeUser,
        subscriptionId: "sub_other",
      }),
    ).rejects.toMatchObject({ code: "permission-denied" });
  });
});

// ──────────────────────────────────────────────────────────────────────────────
// Input validation tests
// ──────────────────────────────────────────────────────────────────────────────

const callFn = (fn: unknown, data: unknown, auth: object = fakeAuth) =>
  (fn as Function)({ data, auth });

describe("createOperatorSubscription — input validation", () => {
  it("throws invalid-argument when user.email is not an email", async () => {
    await expect(
      callFn(createOperatorSubscription, {
        user: {
          email: "not-an-email",
          subscriptionMetadata: { status: "active" },
        },
        paymentMethod: "pm_123",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws invalid-argument when paymentMethod is missing", async () => {
    await expect(
      callFn(createOperatorSubscription, {
        user: {
          email: "test@test.com",
          subscriptionMetadata: { status: "active" },
        },
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("rejects a missing email with a human-readable message before touching Stripe (legacy branch)", async () => {
    await expect(
      callFn(createOperatorSubscription, {
        user: {
          id: "user-1",
          subscriptionMetadata: { status: "active" },
        },
        paymentMethod: "pm_123",
        houseType: "traditional",
        tier: "starter",
      }),
    ).rejects.toMatchObject({
      code: "invalid-argument",
      message: "An email address is required to start a subscription",
    });
    expect(mockInitializeCustomer).not.toHaveBeenCalled();
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it("rejects a missing email before touching Stripe (tier-billing branch)", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    try {
      await expect(
        callFn(createOperatorSubscription, {
          user: {
            id: "user-1",
            subscriptionMetadata: { status: "active" },
          },
          paymentMethod: "pm_123",
          houseType: "traditional",
          tier: "starter",
        }),
      ).rejects.toMatchObject({
        code: "invalid-argument",
        message: "An email address is required to start a subscription",
      });
      expect(mockInitializeCustomer).not.toHaveBeenCalled();
      expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
    } finally {
      delete process.env.TIER_BILLING_ENABLED;
    }
  });
});

describe("reactivateOperatorSubscription", () => {
  it("a canceled legacy Oxford subscription is refused, not recreated", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    mockGetUser.mockResolvedValue({
      ...fakeUser,
      subscriptionMetadata: {
        ...fakeUser.subscriptionMetadata,
        status: "canceled",
        oxfordEnabled: true,
      },
    });

    try {
      await expect(
        call(reactivateOperatorSubscription, { user: fakeUser }),
      ).rejects.toMatchObject({
        code: "failed-precondition",
        message: "This plan is no longer offered. Choose a plan to subscribe again.",
      });
    } finally {
      delete process.env.TIER_BILLING_ENABLED;
    }
    expect(mockReactivateSubscription).not.toHaveBeenCalled();
  });
});

describe("reactivateOperatorSubscription — never creates a duplicate subscription", () => {
  // A tier operator: a canceled one is replaced on the same plan.
  const userWithStatus = (status: string) => ({
    ...fakeUser,
    subscriptionMetadata: {
      ...fakeUser.subscriptionMetadata,
      houseType: "traditional",
      tier: "starter",
      status,
    },
  });

  afterEach(() => {
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  beforeEach(() => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockReactivateSubscription.mockReset();
    mockUncancelSubscription.mockReset();
    mockUpdateUser.mockReset();
    mockUpdateUser.mockResolvedValue(undefined);
  });

  it.each(["active", "trialing"])(
    "is a no-op when the subscription is already live (%s)",
    async (status) => {
      mockGetUser.mockResolvedValue(userWithStatus(status));

      await call(reactivateOperatorSubscription, { user: fakeUser });

      expect(mockReactivateSubscription).not.toHaveBeenCalled();
      expect(mockUncancelSubscription).not.toHaveBeenCalled();
      expect(mockUpdateUser).not.toHaveBeenCalled();
    },
  );

  it("uncancels instead of creating when status is cancelling", async () => {
    mockGetUser.mockResolvedValue(userWithStatus("cancelling"));
    mockUncancelSubscription.mockResolvedValue({ status: "active", cancel_at_period_end: false });

    await call(reactivateOperatorSubscription, { user: fakeUser });

    expect(mockUncancelSubscription).toHaveBeenCalledWith("sub_fake");
    expect(mockReactivateSubscription).not.toHaveBeenCalled();
  });

  it.each(["canceled"])(
    "creates a replacement subscription from terminal state %s",
    async (status) => {
      mockGetUser.mockResolvedValue(userWithStatus(status));
      mockReactivateSubscription.mockResolvedValue({
        subscriptionId: "sub_new",
        customerId: "cus_fake",
        status: "active",
      });

      await call(reactivateOperatorSubscription, { user: fakeUser });

      expect(mockReactivateSubscription).toHaveBeenCalledTimes(1);
    },
  );

  it.each(["past_due", "unpaid", ""])(
    "refuses rather than double-billing when status is %s",
    async (status) => {
      mockGetUser.mockResolvedValue(userWithStatus(status));

      await expect(
        call(reactivateOperatorSubscription, { user: fakeUser }),
      ).rejects.toMatchObject({ code: "failed-precondition" });
      expect(mockReactivateSubscription).not.toHaveBeenCalled();
    },
  );
});

describe("reactivateOperatorSubscription — input validation", () => {
  it("throws invalid-argument when user.id is missing", async () => {
    await expect(
      callFn(reactivateOperatorSubscription, {
        user: {
          subscriptionMetadata: {
            status: "active",
            subscriptionId: "sub_1",
            customerId: "cus_1",
          },
        },
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws invalid-argument when subscriptionId is missing from metadata", async () => {
    await expect(
      callFn(reactivateOperatorSubscription, {
        user: {
          id: "u1",
          subscriptionMetadata: { status: "active", customerId: "cus_1" },
        },
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws invalid-argument when customerId is missing from metadata", async () => {
    await expect(
      callFn(reactivateOperatorSubscription, {
        user: {
          id: "u1",
          subscriptionMetadata: { status: "active", subscriptionId: "sub_1" },
        },
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

describe("cancelUserSubscription — input validation", () => {
  it("throws invalid-argument when subscriptionId is missing", async () => {
    await expect(
      callFn(cancelUserSubscription, {
        user: { subscriptionMetadata: { status: "active" } },
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

describe("updateSubscriptionGuests — input validation", () => {
  it("throws invalid-argument when action is not add or remove", async () => {
    await expect(
      callFn(updateSubscriptionGuests, {
        ownerUserId: "u1",
        houseIds: ["h1"],
        action: "invalid",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws invalid-argument when ownerUserId is missing", async () => {
    await expect(
      callFn(updateSubscriptionGuests, {
        houseIds: ["h1"],
        action: "add",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

describe("updateSubscriptionHouses — input validation", () => {
  it("throws invalid-argument when action is invalid", async () => {
    await expect(
      callFn(updateSubscriptionHouses, {
        ownerUserId: "u1",
        action: "delete",
        houseIds: ["h1"],
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

describe("sendConfirmationEmail — input validation", () => {
  it("throws invalid-argument when email is not a valid email", async () => {
    await expect(
      callFn(sendConfirmationEmail, {
        email: "not-an-email",
        dynamicLink: "https://example.com",
        name: "Alice",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws invalid-argument when dynamicLink is missing", async () => {
    await expect(
      callFn(sendConfirmationEmail, {
        email: "test@test.com",
        name: "Alice",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

describe("applyBundleDiscount callable", () => {
  it("calls applyBundleDiscountToSubscription with correct houseCount for 3 houses", async () => {
    mockGetUser.mockResolvedValue(fakeUserWith3Houses);
    await call(applyBundleDiscount, { userId: "user-1" });
    expect(mockApplyBundleDiscountToSubscription).toHaveBeenCalledWith(
      "sub_fake",
      3,
    );
  });

  it("calls applyBundleDiscountToSubscription with correct houseCount for 5 houses", async () => {
    mockGetUser.mockResolvedValue(fakeUserWith5Houses);
    await call(applyBundleDiscount, { userId: "user-1" });
    expect(mockApplyBundleDiscountToSubscription).toHaveBeenCalledWith(
      "sub_fake",
      5,
    );
  });

  it("calls applyBundleDiscountToSubscription with correct houseCount for 2 houses (no discount)", async () => {
    mockGetUser.mockResolvedValue(fakeUserWith2Houses);
    await call(applyBundleDiscount, { userId: "user-1" });
    expect(mockApplyBundleDiscountToSubscription).toHaveBeenCalledWith(
      "sub_fake",
      2,
    );
  });

  it("skips Stripe call when user has no subscriptionId", async () => {
    const userWithoutSubId = {
      ...fakeUser,
      subscriptionMetadata: {
        ...fakeUser.subscriptionMetadata,
        subscriptionId: undefined,
      },
    };
    mockGetUser.mockResolvedValue(userWithoutSubId);
    await call(applyBundleDiscount, { userId: "user-1" });
    expect(mockApplyBundleDiscountToSubscription).not.toHaveBeenCalled();
  });

  it("does not apply a bundle coupon to a tier subscription", async () => {
    const tierUser = {
      ...fakeUser,
      subscriptionMetadata: {
        subscriptionId: "sub_tier",
        tier: "professional",
        houseType: "traditional",
        houses: { "house-1": { numberOfGuests: 0 } },
      },
    };
    mockGetUser.mockResolvedValue(tierUser);
    await call(applyBundleDiscount, { userId: "user-1" });
    expect(mockApplyBundleDiscountToSubscription).not.toHaveBeenCalled();
  });

  it("throws unauthenticated when no auth", async () => {
    await expect(
      call(applyBundleDiscount, { userId: "user-1" }, null as any),
    ).rejects.toMatchObject({ code: "unauthenticated" });
  });

  it("throws invalid-argument when userId is missing", async () => {
    await expect(call(applyBundleDiscount, {})).rejects.toMatchObject({
      code: "invalid-argument",
    });
  });
});

describe("createSubscription — tier routing", () => {
  const fakeMetaBase = {
    customerId: "cus_tier",
    subscriptionId: "sub_tier",
    houses: {},
    items: { houseItemId: "", guestItemId: "" },
    currentPeriodEnd: Date.now() + 1000000,
  };

  beforeEach(() => {
    process.env.STRIPE_PRICE_TRAD_PROFESSIONAL = "price_test_pro_123";
    process.env.TIER_BILLING_ENABLED = "true";
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue({
      ...fakeMetaBase,
      houseType: "traditional",
      tier: "professional",
    });
    mockUpdateUser.mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_PROFESSIONAL;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
    delete process.env.TIER_BILLING_ENABLED;
  });

  it("resolves priceId and persists tier metadata for a valid traditional/professional tier", async () => {
    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "professional",
    });

    expect(mockUpdateUser).toHaveBeenCalledWith(
      fakeUser.id,
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({
          houseType: "traditional",
          tier: "professional",
          maxResidents: 20,
          maxProperties: 3,
        }),
      }),
    );
  });

  it("throws invalid-argument for an unrecognized tier string", async () => {
    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "nonexistent",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws internal when the env var for the tier is not set", async () => {
    delete process.env.STRIPE_PRICE_TRAD_STARTER;

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "starter",
      }),
    ).rejects.toMatchObject({ code: "internal" });
  });

  it("throws invalid-argument when houseType is not traditional or oxford", async () => {
    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "unknown",
        tier: "starter",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });

  it("throws invalid-argument when tier is missing", async () => {
    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
  });
});

describe("tier subscriptions skip Stripe quantity updates", () => {
  const tierUserAtResidentCap = {
    ...fakeUser,
    subscriptionMetadata: {
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      subscriptionItemId: "si_tier",
      status: "trialing",
      houseType: "traditional",
      tier: "starter",
      maxResidents: 10,
      maxProperties: 1,
      houses: { "house-1": { numberOfGuests: 10 } },
    },
  };
  const tierUserUnderCap = {
    ...fakeUser,
    subscriptionMetadata: {
      ...tierUserAtResidentCap.subscriptionMetadata,
      // Professional allows multiProperty (P-7) so the numeric cap — not the
      // capability gate — is what bounds these multi-house cases.
      tier: "professional",
      maxResidents: 10,
      maxProperties: 3,
      houses: { "house-1": { numberOfGuests: 2 } },
    },
  };

  it("enforces the resident cap and does not call Stripe for a tier sub (guests add)", async () => {
    mockGetUser.mockResolvedValue(tierUserAtResidentCap);
    await expect(
      call(updateSubscriptionGuests, {
        ownerUserId: "user-1",
        houseIds: ["house-1"],
        action: "add",
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(mockUpdateSubscriptionItem).not.toHaveBeenCalled();
  });

  it("persists occupancy without Stripe when adding a resident under cap", async () => {
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    mockUpdateUser.mockResolvedValue(undefined);
    await call(updateSubscriptionGuests, {
      ownerUserId: "user-1",
      houseIds: ["house-1"],
      action: "add",
    });
    expect(mockUpdateSubscriptionItem).not.toHaveBeenCalled();
    expect(mockUpdateUser).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({
          tier: "professional",
          houses: { "house-1": { numberOfGuests: 3 } },
        }),
      }),
    );
  });

  it("rejects adding a resident to a house not on the subscription (no implicit house creation)", async () => {
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    mockUpdateUser.mockResolvedValue(undefined);
    await expect(
      call(updateSubscriptionGuests, {
        ownerUserId: "user-1",
        houseIds: ["house-unknown"],
        action: "add",
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("enforces the property cap across a multi-house add (no batch bypass)", async () => {
    // maxProperties 3, 1 existing house; adding 3 more would total 4 > cap.
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    mockUpdateUser.mockResolvedValue(undefined);
    await expect(
      call(updateSubscriptionHouses, {
        ownerUserId: "user-1",
        action: "add",
        houseIds: ["house-2", "house-3", "house-4"],
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("enforces the property cap and does not call Stripe for a tier sub (houses add)", async () => {
    const atPropertyCap = {
      ...fakeUser,
      subscriptionMetadata: {
        ...tierUserUnderCap.subscriptionMetadata,
        maxProperties: 1,
        houses: { "house-1": { numberOfGuests: 0 } },
      },
    };
    mockGetUser.mockResolvedValue(atPropertyCap);
    await expect(
      call(updateSubscriptionHouses, {
        ownerUserId: "user-1",
        action: "add",
        houseIds: ["house-2"],
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(mockUpdateSubscriptionItem).not.toHaveBeenCalled();
    expect(mockApplyBundleDiscountToSubscription).not.toHaveBeenCalled();
  });

  it("persists a new house without Stripe or bundle discount when under property cap", async () => {
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    mockUpdateUser.mockResolvedValue(undefined);
    await call(updateSubscriptionHouses, {
      ownerUserId: "user-1",
      action: "add",
      houseIds: ["house-2"],
    });
    expect(mockUpdateSubscriptionItem).not.toHaveBeenCalled();
    expect(mockApplyBundleDiscountToSubscription).not.toHaveBeenCalled();
    expect(mockUpdateUser).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({
          houses: expect.objectContaining({
            "house-2": { numberOfGuests: 0 },
          }),
        }),
      }),
    );
  });

  it.each([
    ["owned by another operator", { id: "house-2", ownerId: "someone-else" }],
    ["missing", undefined],
  ])(
    "rejects adding a house %s to the subscription map",
    async (_label, houseDoc) => {
      // The map is createHouses' proof of ownership on retry; letting any id in
      // would let a caller later claim superAdmin on someone else's house.
      mockGetUser.mockResolvedValue(tierUserUnderCap);
      mockGetHouse.mockResolvedValueOnce(houseDoc as any);
      await expect(
        call(updateSubscriptionHouses, {
          ownerUserId: "user-1",
          action: "add",
          houseIds: ["house-2"],
        }),
      ).rejects.toMatchObject({ code: "permission-denied" });
      expect(mockGetHouse).toHaveBeenCalledWith("house-2");
      expect(mockUpdateUser).not.toHaveBeenCalled();
    },
  );

  it("removes a deleted house from the subscription map", async () => {
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    mockUpdateUser.mockResolvedValue(undefined);
    mockGetHouse.mockResolvedValueOnce(undefined as any);
    await call(updateSubscriptionHouses, {
      ownerUserId: "user-1",
      action: "remove",
      houseIds: ["house-1"],
    });
    expect(mockGetHouse).toHaveBeenCalledWith("house-1");
    expect(mockUpdateUser).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({ houses: {} }),
      }),
    );
  });

  it.each([
    ["owned by the caller", { id: "house-1", ownerId: "user-1" }],
    ["whose ownerId was rewritten", { id: "house-1", ownerId: "someone-else" }],
  ])(
    "refuses to remove a house that still exists (%s), so the cap cannot be bypassed",
    async (_label, houseDoc) => {
      mockGetUser.mockResolvedValue(tierUserUnderCap);
      mockGetHouse.mockResolvedValueOnce(houseDoc);
      await expect(
        call(updateSubscriptionHouses, {
          ownerUserId: "user-1",
          action: "remove",
          houseIds: ["house-1"],
        }),
      ).rejects.toMatchObject({ code: "failed-precondition" });
      expect(mockUpdateUser).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "an owned house mixed with another operator's",
      { id: "house-3", ownerId: "someone-else" },
    ],
    ["an owned house mixed with a missing one", undefined],
  ])("rejects a batch adding %s", async (_label, secondDoc) => {
    // One bad id denies the whole batch: no partial map update.
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    mockGetHouse
      .mockResolvedValueOnce({ id: "house-2", ownerId: "user-1" })
      .mockResolvedValueOnce(secondDoc as any);
    await expect(
      call(updateSubscriptionHouses, {
        ownerUserId: "user-1",
        action: "add",
        houseIds: ["house-2", "house-3"],
      }),
    ).rejects.toMatchObject({ code: "permission-denied" });
    expect(mockGetHouse).toHaveBeenCalledTimes(2);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("rejects removing with an empty houseIds list", async () => {
    mockGetUser.mockResolvedValue(tierUserUnderCap);
    await expect(
      call(updateSubscriptionHouses, {
        ownerUserId: "user-1",
        action: "remove",
        houseIds: [],
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("denies a second property on a tier without the multiProperty capability (P-7)", async () => {
    // Starter has multiProperty=false: adding a 2nd house is blocked by the
    // capability gate, independent of the numeric cap.
    const starterSingleHouse = {
      ...fakeUser,
      subscriptionMetadata: {
        ...tierUserAtResidentCap.subscriptionMetadata,
        houseType: "traditional",
        tier: "starter",
        houses: { "house-1": { numberOfGuests: 0 } },
      },
    };
    mockGetUser.mockResolvedValue(starterSingleHouse);
    await expect(
      call(updateSubscriptionHouses, {
        ownerUserId: "user-1",
        action: "add",
        houseIds: ["house-2"],
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});

describe("createOperatorSubscription — tier-billing flag branch", () => {
  afterEach(() => {
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("uses initializeTierCustomer (not legacy) when the flag is on", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      subscriptionItemId: "si_tier",
      status: "trialing",
      houseType: "traditional",
      tier: "starter",
    });
    mockUpdateUser.mockResolvedValue(undefined);

    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "starter",
    });

    expect(mockInitializeTierCustomer).toHaveBeenCalledWith(
      fakeUser.email,
      "pm_test",
      "traditional",
      "starter",
      fakeUser.id,
      "month",
      expect.objectContaining({ key: expect.any(String) }),
      undefined, // no 3-D Secure SetupIntent: a first call
    );
    expect(mockInitializeCustomer).not.toHaveBeenCalled();
    // Tier caps from SUBSCRIPTION_TIERS.traditional.starter are persisted.
    expect(mockUpdateUser).toHaveBeenCalledWith(
      fakeUser.id,
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({
          subscriptionItemId: "si_tier",
          status: "trialing",
          maxResidents: 10,
          maxProperties: 1,
        }),
      }),
    );
  });

  it("stores the tier subscription's period end on the subscriptions doc", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    const periodEnd = Date.now() + 7 * 86400000;
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      subscriptionItemId: "si_tier",
      status: "trialing",
      houseType: "traditional",
      tier: "starter",
      currentPeriodEnd: periodEnd,
    });
    mockUpdateUser.mockResolvedValue(undefined);

    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "starter",
    });

    expect(mockUpdateUser).toHaveBeenCalledWith(
      fakeUser.id,
      expect.objectContaining({
        subscriptionMetadata: expect.objectContaining({ currentPeriodEnd: periodEnd }),
      }),
    );
    expect(mockUpsertSubscriptionDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeSubscriptionId: "sub_tier",
        currentPeriodEnd: new Date(periodEnd).toISOString(),
      }),
    );
  });

  it("forwards an annual billingInterval to initializeTierCustomer", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    process.env.STRIPE_PRICE_TRAD_STARTER_ANNUAL = "price_starter_year";
    mockGetUser.mockResolvedValue(freshUser);
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      subscriptionItemId: "si_tier",
      status: "trialing",
      houseType: "traditional",
      tier: "starter",
    });
    mockUpdateUser.mockResolvedValue(undefined);

    await call(createOperatorSubscription, {
      user: fakeUser,
      paymentMethod: "pm_test",
      houseType: "traditional",
      tier: "starter",
      billingInterval: "year",
    });

    expect(mockInitializeTierCustomer).toHaveBeenCalledWith(
      fakeUser.email,
      "pm_test",
      "traditional",
      "starter",
      fakeUser.id,
      "year",
      expect.objectContaining({ key: expect.any(String) }),
      undefined, // no 3-D Secure SetupIntent: a first call
    );
    // The subscriptions doc names the price the plan is on, not the monthly one.
    expect(mockUpsertSubscriptionDoc).toHaveBeenCalledWith(
      expect.objectContaining({ planId: "price_starter_year" }),
    );
    delete process.env.STRIPE_PRICE_TRAD_STARTER_ANNUAL;
  });

  it("refuses an annual checkout before Stripe when no annual price is configured", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    delete process.env.STRIPE_PRICE_TRAD_STARTER_ANNUAL;
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "starter",
        billingInterval: "year",
      }),
    ).rejects.toMatchObject({ code: "internal" });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it("rejects an invalid billingInterval with invalid-argument", async () => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "starter",
        billingInterval: "weekly",
      }),
    ).rejects.toMatchObject({ code: "invalid-argument" });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it("refuses, before Stripe, when the flag is off (no legacy fallback)", async () => {
    process.env.TIER_BILLING_ENABLED = "false";
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "professional",
      }),
    ).rejects.toMatchObject({
      code: "failed-precondition",
      message: "New subscriptions are not available right now",
    });

    expect(mockInitializeCustomer).not.toHaveBeenCalled();
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });
});


describe("post-legacy subscription shape", () => {
  const nonTierUser = {
    id: "user-1",
    email: "user@test.com",
    subscriptionMetadata: {
      customerId: "cus_fake",
      subscriptionId: "sub_fake",
      houses: { "house-1": { numberOfGuests: 0 } },
    },
  };

  beforeEach(() => {
    mockUpdateUser.mockReset();
    mockUpdateUser.mockResolvedValue(undefined);
    mockUpdateSubscriptionItem.mockReset();
  });

  it.each([
    ["updateSubscriptionHouses", () => updateSubscriptionHouses],
    ["updateSubscriptionGuests", () => updateSubscriptionGuests],
  ])("%s refuses a subscription with no tier", async (_name, fn) => {
    mockGetUser.mockResolvedValue(nonTierUser);

    await expect(
      call(fn(), {
        ownerUserId: "user-1",
        houseIds: ["house-1"],
        action: "add",
        amountToAdjust: 1,
      }),
    ).rejects.toMatchObject({ code: "failed-precondition" });
    // No Stripe quantity model remains, so nothing should have been billed.
    expect(mockUpdateSubscriptionItem).not.toHaveBeenCalled();
  });

  it("updateSubscriptionHouses returns the updated user, not undefined", async () => {
    // The mobile setup wizard reads subscriptionMetadata off the result; the
    // tier branch used to return undefined and crash it.
    mockGetUser.mockResolvedValue({
      id: "user-1",
      subscriptionMetadata: {
        customerId: "cus_fake",
        subscriptionId: "sub_fake",
        tier: "professional",
        houseType: "traditional",
        maxProperties: 3,
        houses: {},
      },
    });

    const result = await call(updateSubscriptionHouses, {
      ownerUserId: "user-1",
      houseIds: ["house-new"],
      action: "add",
      amountToAdjust: 1,
    });

    expect(result).toBeDefined();
    expect(result.subscriptionMetadata.houses).toHaveProperty("house-new");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// No legacy fallback (SUB-003): with tier billing off, checkout refuses rather
// than silently creating the legacy two-item shape, and a canceled legacy
// subscription is not recreated. Returning operators buy a tier at checkout.
// ─────────────────────────────────────────────────────────────────────────────
describe("checkout and reactivation refuse the legacy shape", () => {
  afterEach(() => {
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("a canceled tier subscription is not recreated while tier billing is off", async () => {
    delete process.env.TIER_BILLING_ENABLED;
    mockGetUser.mockResolvedValue({
      ...fakeUser,
      subscriptionMetadata: {
        ...fakeUser.subscriptionMetadata,
        status: "canceled",
        houseType: "traditional",
        tier: "starter",
      },
    });

    await expect(call(reactivateOperatorSubscription, { user: fakeUser })).rejects.toMatchObject({
      code: "failed-precondition",
      message: "New subscriptions are not available right now",
    });
    expect(mockReactivateSubscription).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Sales-open switch: until the new app is released, no new subscription starts.
// ─────────────────────────────────────────────────────────────────────────────
describe("checkout and reactivation wait for sales to open", () => {
  beforeEach(() => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockIsSalesOpen.mockResolvedValue(false);
  });
  afterEach(() => {
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
    mockIsSalesOpen.mockResolvedValue(true);
  });

  it("checkout refuses while sales are closed, before Stripe is called", async () => {
    mockGetUser.mockResolvedValue(freshUser);

    await expect(
      call(createOperatorSubscription, {
        user: fakeUser,
        paymentMethod: "pm_test",
        houseType: "traditional",
        tier: "starter",
      }),
    ).rejects.toMatchObject({
      code: "failed-precondition",
      message: "Subscriptions open when the new Regroup app is released",
    });
    expect(mockInitializeTierCustomer).not.toHaveBeenCalled();
  });

  it("a canceled tier subscription is not replaced while sales are closed", async () => {
    mockGetUser.mockResolvedValue({
      ...fakeUser,
      subscriptionMetadata: {
        ...fakeUser.subscriptionMetadata,
        status: "canceled",
        houseType: "traditional",
        tier: "starter",
      },
    });

    await expect(call(reactivateOperatorSubscription, { user: fakeUser })).rejects.toMatchObject({
      code: "failed-precondition",
      message: "Subscriptions open when the new Regroup app is released",
    });
    expect(mockReactivateSubscription).not.toHaveBeenCalled();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// A replacement subscription is recorded where the webhooks and the houses see
// it: the subscriptions doc the webhook handlers look up, Stripe's own status
// on the operator, and that status on the operator's houses.
// ─────────────────────────────────────────────────────────────────────────────
describe("reactivating a canceled subscription records the replacement", () => {
  beforeEach(() => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockUpdateUser.mockResolvedValue(undefined);
  });
  afterEach(() => {
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("stores Stripe's status, seeds the subscriptions doc and writes the houses", async () => {
    const periodEnd = 1767225600000;
    mockGetUser.mockResolvedValue({
      ...fakeUser,
      subscriptionMetadata: {
        ...fakeUser.subscriptionMetadata,
        status: "canceled",
        houseType: "traditional",
        tier: "starter",
      },
    });
    mockReactivateSubscription.mockResolvedValue({
      subscriptionId: "sub_replacement",
      customerId: "cus_fake",
      status: "incomplete",
      currentPeriodEnd: periodEnd,
      houseType: "traditional",
      tier: "starter",
    });

    const result = await call(reactivateOperatorSubscription, { user: fakeUser });

    expect(result.subscriptionMetadata).toMatchObject({
      subscriptionId: "sub_replacement",
      status: "incomplete",
    });
    expect(mockUpsertSubscriptionDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        stripeSubscriptionId: "sub_replacement",
        stripeCustomerId: "cus_fake",
        status: "incomplete",
        planId: "price_starter",
        userId: fakeUser.id,
        currentPeriodEnd: new Date(periodEnd).toISOString(),
      }),
    );
    expect(mockSetOperatorHousesStatus).toHaveBeenCalledWith(fakeUser.id, "incomplete");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// M8: once Stripe has created the subscription, a failed write must not leave
// it billing an account the web then deletes. The callable cancels it (through
// closeOperatorBilling, which checks Stripe ties it to the caller) and says so.
// ─────────────────────────────────────────────────────────────────────────────
describe("createOperatorSubscription — a failure after Stripe is reversed", () => {
  const { logger } = jest.requireMock<{ logger: { error: jest.Mock } }>("firebase-functions");
  const input = {
    user: fakeUser,
    paymentMethod: "pm_test",
    houseType: "traditional",
    tier: "starter",
  };

  beforeEach(() => {
    process.env.TIER_BILLING_ENABLED = "true";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockGetUser.mockResolvedValue(freshUser);
    mockUpdateUser.mockResolvedValue(undefined);
    mockInitializeTierCustomer.mockResolvedValue({
      customerId: "cus_tier",
      subscriptionId: "sub_tier",
      subscriptionItemId: "si_tier",
      status: "trialing",
      houseType: "traditional",
      tier: "starter",
    });
  });
  afterEach(() => {
    delete process.env.TIER_BILLING_ENABLED;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("cancels the new subscription when the operator record can't be written", async () => {
    mockWriteOperatorSubscription.mockRejectedValueOnce(new Error("firestore unavailable"));

    await expect(call(createOperatorSubscription, input)).rejects.toMatchObject({
      code: "internal",
      message: expect.stringContaining("You have not been charged"),
    });
    expect(mockCloseOperatorBilling).toHaveBeenCalledWith(fakeUser.id, "sub_tier", "cus_tier");
    expect(mockGrantPotentialSuperAdminClaim).not.toHaveBeenCalled();
    expect(jest.requireMock<{ sendEmail: jest.Mock }>("../../util/email").sendEmail).not.toHaveBeenCalled();
  });

  it("cancels the new subscription when the subscriptions doc can't be written", async () => {
    mockUpsertSubscriptionDoc.mockRejectedValueOnce(new Error("firestore unavailable"));

    await expect(call(createOperatorSubscription, input)).rejects.toMatchObject({
      code: "internal",
      message: expect.stringContaining("You have not been charged"),
    });
    expect(mockCloseOperatorBilling).toHaveBeenCalledWith(fakeUser.id, "sub_tier", "cus_tier");
  });

  it("logs a live orphan and points to support when the cancel fails too", async () => {
    mockWriteOperatorSubscription.mockRejectedValueOnce(new Error("firestore unavailable"));
    mockCloseOperatorBilling.mockRejectedValueOnce(new Error("stripe unavailable"));

    const error = await call(createOperatorSubscription, input).catch((e: unknown) => e);

    expect(error).toMatchObject({ code: "internal" });
    expect((error as Error).message).toContain("contact support");
    expect((error as Error).message).not.toContain("not been charged");
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining("left live"),
      expect.objectContaining({ userId: fakeUser.id, subscriptionId: "sub_tier" }),
    );
  });

  it("leaves a successful checkout's subscription alone", async () => {
    await call(createOperatorSubscription, input);

    expect(mockCloseOperatorBilling).not.toHaveBeenCalled();
  });
});
