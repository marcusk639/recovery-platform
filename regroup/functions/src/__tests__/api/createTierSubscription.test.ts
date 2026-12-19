// src/__tests__/api/createTierSubscription.test.ts
//
// NOTE (Task 0 deviation): The migration plan suggested
// `jest.mock("../../util/stripe")`, but api/stripe.ts does NOT import
// util/stripe.ts. Its `stripe` client is a lazy Proxy wrapping `new Stripe(...)`
// from the `stripe` npm package directly. So — matching the convention already
// used in stripeWebhook.test.ts and subscriptions.test.ts — we mock the `stripe`
// package itself and assert against the mocked `subscriptions.create`.

const mockSubscriptionsCreate = jest.fn();
const mockCustomersCreate = jest.fn();
// initializeTierCustomer now confirms an off-session SetupIntent between
// customers.create and subscriptions.create (spec item 9 — card validation at
// signup), so the client mock has to expose setupIntents/customers.del too.
const mockSetupIntentsCreate = jest.fn();
const mockCustomersDel = jest.fn();

jest.mock("stripe", () =>
  jest.fn().mockImplementation(() => ({
    subscriptions: {
      create: (...args: unknown[]) => mockSubscriptionsCreate(...args),
    },
    customers: {
      create: (...args: unknown[]) => mockCustomersCreate(...args),
      del: (...args: unknown[]) => mockCustomersDel(...args),
    },
    setupIntents: {
      create: (...args: unknown[]) => mockSetupIntentsCreate(...args),
    },
  })),
);

import {
  createSubscription,
  createTierSubscription,
  initializeTierCustomer,
  LOCKED_CREATE_TIMEOUT_MS,
  TRIAL_PERIOD_DAYS,
} from "../../api/stripe";

describe("createTierSubscription", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test";
    process.env.STRIPE_API_VERSION = "2026-01-28.clover";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      items: { data: [{ id: "si_1" }] },
    });
  });

  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("creates a single-item subscription using the resolved tier price", async () => {
    await createTierSubscription("cus_1", "traditional", "starter", "uid_1");

    expect(mockSubscriptionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_1",
        items: [{ price: "price_starter", quantity: 1 }],
        trial_period_days: TRIAL_PERIOD_DAYS,
        metadata: {
          userId: "uid_1",
          houseType: "traditional",
          tier: "starter",
          billingInterval: "month",
        },
      }),
    );
  });

  it("uses the annual price + records the interval when billing yearly", async () => {
    process.env.STRIPE_PRICE_TRAD_STARTER_ANNUAL = "price_starter_annual";

    await createTierSubscription(
      "cus_1",
      "traditional",
      "starter",
      "uid_1",
      "year",
    );

    expect(mockSubscriptionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        items: [{ price: "price_starter_annual", quantity: 1 }],
        trial_period_days: 7,
        metadata: {
          userId: "uid_1",
          houseType: "traditional",
          tier: "starter",
          billingInterval: "year",
        },
      }),
    );

    delete process.env.STRIPE_PRICE_TRAD_STARTER_ANNUAL;
  });
});

describe("initializeTierCustomer — oxfordEnabled", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test";
    process.env.STRIPE_API_VERSION = "2026-01-28.clover";
    process.env.STRIPE_PRICE_OXFORD_STANDARD = "price_oxford_standard";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockCustomersCreate.mockResolvedValue({ id: "cus_1" });
    // Card validation must pass for these tests to reach subscription creation.
    mockSetupIntentsCreate.mockResolvedValue({ status: "succeeded" });
    mockCustomersDel.mockResolvedValue({ id: "cus_1", deleted: true });
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      status: "trialing",
      items: { data: [{ id: "si_1" }] },
    });
  });

  afterEach(() => {
    delete process.env.STRIPE_PRICE_OXFORD_STANDARD;
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("sets oxfordEnabled true for an oxford house type", async () => {
    const meta = await initializeTierCustomer(
      "op@example.com",
      "pm_123",
      "oxford",
      "standard",
      "user_1",
      "month",
    );

    expect(meta.oxfordEnabled).toBe(true);
  });

  it("sets oxfordEnabled false for a traditional house type", async () => {
    const meta = await initializeTierCustomer(
      "op@example.com",
      "pm_123",
      "traditional",
      "starter",
      "user_1",
      "month",
    );

    expect(meta.oxfordEnabled).toBe(false);
  });

  it("creates tier subscriptions with a 7-day trial", async () => {
    expect(TRIAL_PERIOD_DAYS).toBe(7);

    await initializeTierCustomer(
      "op@example.com",
      "pm_123",
      "traditional",
      "starter",
      "user_1",
      "month",
    );

    // initializeTierCustomer now also passes an idempotency key, so the call
    // carries a second argument.
    expect(mockSubscriptionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({ trial_period_days: 7 }),
      expect.objectContaining({ idempotencyKey: expect.any(String) }),
    );
  });
});

// Under the checkout lock: one bounded try, so a create that passed
// assertCheckoutHeld can't finish after the lock expired and a retry took it.
describe("createTierSubscription under the checkout lock", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
  });

  it("sends one try with a bounded timeout", async () => {
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      status: "trialing",
      items: { data: [{ id: "si_1" }] },
    });
    await createTierSubscription("cus_1", "traditional", "starter", "user_1", "month", "key_1");
    expect(mockSubscriptionsCreate).toHaveBeenCalledWith(expect.anything(), {
      idempotencyKey: "key_1",
      timeout: LOCKED_CREATE_TIMEOUT_MS,
      maxNetworkRetries: 0,
    });
  });
});

describe("initializeTierCustomer — currentPeriodEnd", () => {
  const trialEnd = 1_900_000_000;
  const itemPeriodEnd = 1_900_500_000;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test";
    process.env.STRIPE_API_VERSION = "2026-01-28.clover";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockCustomersCreate.mockResolvedValue({ id: "cus_1" });
    mockSetupIntentsCreate.mockResolvedValue({ status: "succeeded" });
  });

  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  const init = () =>
    initializeTierCustomer("op@example.com", "pm_123", "traditional", "starter", "user_1", "month");

  it("is the trial end, in ms, while the subscription is trialing", async () => {
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      status: "trialing",
      trial_end: trialEnd,
      items: { data: [{ id: "si_1", current_period_end: itemPeriodEnd }] },
    });

    expect((await init()).currentPeriodEnd).toBe(trialEnd * 1000);
  });

  it("is the item's period end, in ms, once it is not trialing", async () => {
    // In API 2026-01-28.clover the period lives on the item, not the subscription.
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      status: "active",
      trial_end: null,
      items: { data: [{ id: "si_1", current_period_end: itemPeriodEnd }] },
    });

    expect((await init()).currentPeriodEnd).toBe(itemPeriodEnd * 1000);
  });

  it("is 0 when Stripe sends no period end, rather than NaN", async () => {
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      status: "active",
      trial_end: null,
      items: { data: [{ id: "si_1" }] },
    });

    expect((await init()).currentPeriodEnd).toBe(0);
  });
});

describe("createSubscription (legacy two-item path)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test";
    process.env.STRIPE_API_VERSION = "2026-01-28.clover";
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      items: { data: [{ id: "si_1" }] },
    });
  });

  it("creates legacy subscriptions with a 7-day trial", async () => {
    await createSubscription("cus_1", false, "uid_1");

    expect(mockSubscriptionsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        customer: "cus_1",
        trial_period_days: 7,
      }),
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Stripe idempotency keys
//
// Without a key, a retry or double-submit creates a SECOND real customer and
// subscription. Firestore keeps only whichever finishes last, so the first
// becomes an orphan that bills forever with nothing pointing at it. Rent
// collection already passes keys; the subscription lifecycle did not.
// ─────────────────────────────────────────────────────────────────────────────
describe("subscription lifecycle idempotency keys", () => {
  const optionsOf = (mock: jest.Mock) => mock.mock.calls[0]?.[1];

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = "sk_test";
    process.env.STRIPE_API_VERSION = "2026-01-28.clover";
    process.env.STRIPE_PRICE_TRAD_STARTER = "price_starter";
    mockCustomersCreate.mockResolvedValue({ id: "cus_new" });
    mockSetupIntentsCreate.mockResolvedValue({ status: "succeeded" });
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      items: { data: [{ id: "si_1" }] },
      status: "trialing",
    });
  });

  afterEach(() => {
    delete process.env.STRIPE_PRICE_TRAD_STARTER;
  });

  it("passes an idempotency key when creating a tier customer", async () => {
    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "starter",
      "uid_1",
    );

    expect(optionsOf(mockCustomersCreate)?.idempotencyKey).toBeTruthy();
  });

  it("passes an idempotency key when creating a tier subscription", async () => {
    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "starter",
      "uid_1",
    );

    expect(optionsOf(mockSubscriptionsCreate)?.idempotencyKey).toBeTruthy();
  });

  it("derives the same key for a repeated identical signup", async () => {
    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "starter",
      "uid_1",
    );
    const first = optionsOf(mockSubscriptionsCreate)?.idempotencyKey;

    jest.clearAllMocks();
    mockCustomersCreate.mockResolvedValue({ id: "cus_new" });
    mockSetupIntentsCreate.mockResolvedValue({ status: "succeeded" });
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      items: { data: [{ id: "si_1" }] },
      status: "trialing",
    });

    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "starter",
      "uid_1",
    );

    // A retry must reuse the key, or Stripe cannot dedupe it.
    expect(optionsOf(mockSubscriptionsCreate)?.idempotencyKey).toBe(first);
  });

  it("derives a different key for a different tier", async () => {
    process.env.STRIPE_PRICE_TRAD_PROFESSIONAL = "price_pro";
    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "starter",
      "uid_1",
    );
    const starterKey = optionsOf(mockSubscriptionsCreate)?.idempotencyKey;

    jest.clearAllMocks();
    mockCustomersCreate.mockResolvedValue({ id: "cus_new" });
    mockSetupIntentsCreate.mockResolvedValue({ status: "succeeded" });
    mockSubscriptionsCreate.mockResolvedValue({
      id: "sub_1",
      items: { data: [{ id: "si_1" }] },
      status: "trialing",
    });

    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "professional",
      "uid_1",
    );

    // Choosing a different tier is a different operation, not a retry.
    expect(optionsOf(mockSubscriptionsCreate)?.idempotencyKey).not.toBe(
      starterKey,
    );
    delete process.env.STRIPE_PRICE_TRAD_PROFESSIONAL;
  });

  // A declined card or a reversed checkout deletes the customer it created.
  // With one key per day, the retry got that deleted customer back from Stripe
  // (or, with a new card, a key-reuse error) until the next UTC day. A retry is
  // a new checkout attempt, under a new lock, so it gets new keys.
  it("gives each checkout attempt its own keys", async () => {
    const keysFor = async (attempt: string) => {
      jest.clearAllMocks();
      mockCustomersCreate.mockResolvedValue({ id: "cus_new" });
      mockSetupIntentsCreate.mockResolvedValue({ status: "succeeded" });
      mockSubscriptionsCreate.mockResolvedValue({
        id: "sub_1",
        items: { data: [{ id: "si_1" }] },
        status: "trialing",
      });
      await initializeTierCustomer(
        "op@example.com",
        "pm_1",
        "traditional",
        "starter",
        "uid_1",
        "month",
        { key: attempt, beforeCreate: async () => undefined },
      );
      return [
        optionsOf(mockCustomersCreate)?.idempotencyKey,
        optionsOf(mockSubscriptionsCreate)?.idempotencyKey,
      ];
    };
    const [firstCustomer, firstSubscription] = await keysFor("1700000000000");
    const [retryCustomer, retrySubscription] = await keysFor("1700000060000");
    expect(retryCustomer).not.toBe(firstCustomer);
    expect(retrySubscription).not.toBe(firstSubscription);
    // The same attempt (Stripe's own network retries) keeps its keys.
    expect(await keysFor("1700000060000")).toEqual([retryCustomer, retrySubscription]);
  });

  it("does not put the operator email in the key", async () => {
    // Keys end up in logs and Stripe request records; keep PII out of them.
    await initializeTierCustomer(
      "op@example.com",
      "pm_1",
      "traditional",
      "starter",
      "uid_1",
    );

    expect(optionsOf(mockCustomersCreate)?.idempotencyKey).not.toContain(
      "op@example.com",
    );
  });
});
