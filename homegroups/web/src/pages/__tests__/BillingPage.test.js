import React from "react";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

// httpsCallable(functions, name) routes to mockCallables[name].
const mockCallables = {};
jest.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns, name) => (data) =>
    (mockCallables[name] || (() => Promise.resolve({ data: {} })))(data),
}));

jest.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth, callback) => {
    callback({ uid: "u1" });
    return () => {};
  },
  signInWithCustomToken: () => Promise.resolve(),
  isSignInWithEmailLink: () => false,
}));

jest.mock("firebase/firestore", () => ({
  collection: () => ({}),
  query: () => ({}),
  where: () => ({}),
  getDocs: () =>
    Promise.resolve({
      docs: [
        { id: "g1", data: () => ({ name: "Tuesday Group", memberCount: 5 }) },
      ],
    }),
}));

jest.mock("../../lib/firebase", () => ({ app: {}, auth: {}, db: {} }));

jest.mock("react-router-dom", () => ({
  useSearchParams: () => [new URLSearchParams("token=t&groupId=g1")],
}));

const BillingPage = require("../BillingPage").default;

const subscriptionInfo = (overrides = {}) => ({
  groupId: "g1",
  subscriptionStatus: "active",
  subscriptionDetails: { currentPeriodEnd: 1767225600 },
  customerDetails: { id: "cus_1" },
  ...overrides,
});

const planPrice = (unitAmount) => ({
  unitAmount,
  currency: "usd",
  interval: "year",
});

/** Renders the page and returns the Plan row's value once it settles. */
async function renderPlan() {
  render(<BillingPage />);
  const label = await screen.findByText("Plan");
  return label.nextSibling;
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockCallables).forEach((k) => delete mockCallables[k]);
  mockCallables.getGroupSubscriptionPrice = jest.fn(() =>
    Promise.resolve({ data: planPrice(2400) }),
  );
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("BillingPage plan price", () => {
  it("shows the price on the group's own subscription", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({
        data: subscriptionInfo({ planPrice: planPrice(2400) }),
      });
    expect(await renderPlan()).toHaveTextContent("$24/year");
  });

  it("shows a grandfathered price, not the current one", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({
        data: subscriptionInfo({ planPrice: planPrice(1200) }),
      });
    expect(await renderPlan()).toHaveTextContent("$12/year");
    expect(screen.queryByText(/\$24/)).not.toBeInTheDocument();
  });

  it("falls back to the current price when the subscription's is unknown", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({ data: subscriptionInfo({ planPrice: null }) });
    const plan = await renderPlan();
    expect(await screen.findByText("$24/year")).toBe(plan);
  });

  it("shows the current price for a canceled group, since reactivating charges it", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({
        data: subscriptionInfo({
          subscriptionStatus: "canceled",
          planPrice: planPrice(1200),
        }),
      });
    const plan = await renderPlan();
    expect(await screen.findByText("$24/year")).toBe(plan);
    expect(screen.queryByText(/\$12/)).not.toBeInTheDocument();
  });

  it("shows the current price when the group must subscribe again", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({
        data: subscriptionInfo({
          subscriptionStatus: "unpaid",
          planPrice: planPrice(1200),
        }),
      });
    const plan = await renderPlan();
    expect(await screen.findByText("$24/year")).toBe(plan);
    expect(screen.queryByText(/\$12/)).not.toBeInTheDocument();
  });

  it("keeps showing the group's own price while a payment is past due", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({
        data: subscriptionInfo({
          subscriptionStatus: "past_due",
          planPrice: planPrice(1200),
        }),
      });
    expect(await renderPlan()).toHaveTextContent("$12/year");
  });

  it("shows no amount when no price can be loaded", async () => {
    mockCallables.getGroupSubscriptionInfo = () =>
      Promise.resolve({ data: subscriptionInfo() });
    mockCallables.getGroupSubscriptionPrice = () =>
      Promise.reject(new Error("offline"));
    await renderPlan();
    expect(await screen.findByText("Annual group plan")).toBeInTheDocument();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
  });
});
