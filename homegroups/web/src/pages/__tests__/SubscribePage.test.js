import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

// The page refuses to load without a publishable key.
process.env.REACT_APP_STRIPE_PUBLISHABLE_KEY = "pk_test_suite";

const mockCreatePaymentMethod = jest.fn();
jest.mock("@stripe/stripe-js", () => ({
  loadStripe: () => Promise.resolve({}),
}));
jest.mock("@stripe/react-stripe-js", () => ({
  Elements: ({ children }) => <>{children}</>,
  CardElement: () => <div data-testid="card-element" />,
  useStripe: () => ({ createPaymentMethod: mockCreatePaymentMethod }),
  useElements: () => ({ getElement: () => ({}) }),
}));

// httpsCallable(functions, name) routes to mockCallables[name].
const mockCallables = {};
jest.mock("firebase/functions", () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns, name) => (data) =>
    (mockCallables[name] || (() => Promise.resolve({ data: {} })))(data),
}));

let mockUser = { uid: "u1" };
jest.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth, callback) => {
    callback(mockUser);
    return () => {};
  },
  signInWithCustomToken: () => Promise.resolve(),
}));

const mockLogEvent = jest.fn();
jest.mock("firebase/analytics", () => ({
  logEvent: (...args) => mockLogEvent(...args),
}));
jest.mock("../../lib/firebase", () => ({ app: {}, auth: {}, analytics: {} }));

jest.mock("react-router-dom", () => ({
  useSearchParams: () => [
    new URLSearchParams(
      "token=t&groupId=g1&groupName=Tuesday%20Group&email=a%40b.co&name=Al&message=hi",
    ),
  ],
}));

const SubscribePage = require("../SubscribePage").default;

/** Renders the page and waits until the live price is on screen. */
async function renderPriced() {
  render(<SubscribePage />);
  await screen.findByText("$24");
}

async function subscribeAndWaitForSuccess() {
  fireEvent.submit(screen.getByRole("button", { name: /Subscribe/ }));
  await screen.findByText("Subscription Active!");
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = { uid: "u1" };
  Object.keys(mockCallables).forEach((k) => delete mockCallables[k]);
  mockCreatePaymentMethod.mockResolvedValue({ paymentMethod: { id: "pm_1" } });
  mockCallables.requestAdminAccessWithSubscription = () =>
    Promise.resolve({ data: { success: true, subscriptionId: "sub_1" } });
  mockCallables.getGroupSubscriptionPrice = () =>
    Promise.resolve({
      data: { unitAmount: 2400, currency: "usd", interval: "year" },
    });
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("SubscribePage", () => {
  it("shows the live annual price on the card and the Subscribe button", async () => {
    await renderPriced();
    expect(
      screen.getByRole("button", { name: "🔒 Subscribe - $24/year" }),
    ).toBeEnabled();
    expect(screen.queryByText(/\$12/)).not.toBeInTheDocument();
  });

  it("blocks Subscribe when the price cannot be loaded, so nothing is charged unseen", async () => {
    const request = jest.fn();
    mockCallables.requestAdminAccessWithSubscription = request;
    mockCallables.getGroupSubscriptionPrice = () =>
      Promise.reject(new Error("offline"));
    render(<SubscribePage />);
    await screen.findByText(/couldn't load the price/i);
    const button = screen.getByRole("button", { name: /Subscribe/ });
    expect(button).toBeDisabled();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
    fireEvent.submit(button);
    expect(mockCreatePaymentMethod).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("creates the subscription with the card and shows success", async () => {
    const request = jest.fn(() =>
      Promise.resolve({ data: { success: true, subscriptionId: "sub_1" } }),
    );
    mockCallables.requestAdminAccessWithSubscription = request;
    await renderPriced();
    await subscribeAndWaitForSuccess();
    expect(request).toHaveBeenCalledWith({
      paymentMethodId: "pm_1",
      groupId: "g1",
      email: "a@b.co",
      name: "Al",
      message: "hi",
    });
  });

  it("records the attempt and the completion at the live price", async () => {
    await renderPriced();
    await subscribeAndWaitForSuccess();
    const priced = { price_usd: 24, billing_period: "annual" };
    expect(mockLogEvent).toHaveBeenCalledWith(
      {},
      "subscription_attempt",
      priced,
    );
    expect(mockLogEvent).toHaveBeenCalledWith(
      {},
      "subscription_complete",
      priced,
    );
  });

  it("asks for the app when nobody is signed in", async () => {
    mockUser = null;
    render(<SubscribePage />);
    expect(
      await screen.findByText(/Authentication required/),
    ).toBeInTheDocument();
  });
});
