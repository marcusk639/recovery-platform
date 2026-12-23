import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";

// The page logs an error at load without a publishable key.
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

const mockUser = {
  uid: "u1",
  email: "a@b.co",
  displayName: "Al",
  emailVerified: true,
};
jest.mock("firebase/auth", () => ({
  onAuthStateChanged: (_auth, callback) => {
    callback(mockUser);
    return () => {};
  },
}));

jest.mock("../../lib/firebase", () => ({ app: {}, auth: {}, functions: {} }));

jest.mock("react-router-dom", () => ({
  useParams: () => ({ id: "g1" }),
  useNavigate: () => jest.fn(),
  Link: ({ to, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const ClaimGroupPage = require("../ClaimGroupPage").default;

const subscribeButton = () => screen.getByRole("button", { name: /Subscribe/ });

beforeEach(() => {
  jest.clearAllMocks();
  Object.keys(mockCallables).forEach((k) => delete mockCallables[k]);
  mockCreatePaymentMethod.mockResolvedValue({ paymentMethod: { id: "pm_1" } });
  mockCallables.getPublicGroupProfile = () =>
    Promise.resolve({ data: { id: "g1", name: "Tuesday Group" } });
  mockCallables.requestAdminAccessWithSubscription = () =>
    Promise.resolve({ data: { success: true } });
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

describe("ClaimGroupPage price", () => {
  it("shows the live annual price in the summary and on the Subscribe button", async () => {
    render(<ClaimGroupPage />);
    expect(
      await screen.findByRole("button", { name: "Subscribe — $24/year" }),
    ).toBeEnabled();
    expect(
      screen.getByText(/\$24\/year subscription for Tuesday Group/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\$12/)).not.toBeInTheDocument();
  });

  it("shows no amount and blocks Subscribe while the price is loading", async () => {
    mockCallables.getGroupSubscriptionPrice = () => new Promise(() => {});
    render(<ClaimGroupPage />);
    await screen.findByText(/subscription for Tuesday Group/);
    expect(subscribeButton()).toBeDisabled();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
  });

  it("blocks Subscribe when the price cannot be loaded, so nothing is charged unseen", async () => {
    const request = jest.fn();
    mockCallables.requestAdminAccessWithSubscription = request;
    mockCallables.getGroupSubscriptionPrice = () =>
      Promise.reject(new Error("offline"));
    render(<ClaimGroupPage />);
    await screen.findByText(/couldn't load the price/i);
    expect(subscribeButton()).toBeDisabled();
    expect(screen.queryByText(/\$\d/)).not.toBeInTheDocument();
    fireEvent.submit(subscribeButton());
    expect(mockCreatePaymentMethod).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("claims the group with the card once the price is shown", async () => {
    const request = jest.fn(() => Promise.resolve({ data: { success: true } }));
    mockCallables.requestAdminAccessWithSubscription = request;
    render(<ClaimGroupPage />);
    fireEvent.submit(
      await screen.findByRole("button", { name: "Subscribe — $24/year" }),
    );
    expect(
      await screen.findByText(/You're now the admin for Tuesday Group/),
    ).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ paymentMethodId: "pm_1", groupId: "g1" }),
    );
  });
});
