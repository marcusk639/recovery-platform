import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

// The public pricing pages once said $12/year while checkout charged the
// product's default price ($24/year). They must show the live price, or no
// number at all.

// httpsCallable(functions, name) routes to mockCallables[name].
const mockCallables = {};
jest.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns, name) => (data) =>
    (mockCallables[name] || (() => Promise.resolve({ data: {} })))(data),
}));

let mockUser = null;
jest.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, callback) => {
    callback(mockUser);
    return () => {};
  },
}));

jest.mock('../../lib/firebase', () => ({ app: {}, auth: {}, functions: {} }));
jest.mock('react-intersection-observer', () => ({
  // The real hook returns [ref, inView] with ref/inView properties too.
  useInView: () => Object.assign([() => {}, true], { ref: () => {}, inView: true }),
}));
jest.mock('../../components/NewsletterSignup', () => () => null);
jest.mock('../../components/LeadCaptureForm', () => () => null);
jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...rest }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const PricingPage = require('../PricingPage').default;
const IntergroupsPage = require('../IntergroupsPage').default;

const noOldPrice = () => {
  expect(document.body.textContent).not.toMatch(/\$12\b/);
  expect(document.body.textContent).not.toMatch(/\$1\/month/);
};

beforeEach(() => {
  mockUser = null;
  Object.keys(mockCallables).forEach((k) => delete mockCallables[k]);
  mockCallables.getGroupSubscriptionPrice = jest.fn(() =>
    Promise.resolve({
      data: { unitAmount: 2400, currency: 'usd', interval: 'year' },
    }),
  );
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe.each([
  ['PricingPage', PricingPage],
  ['IntergroupsPage', IntergroupsPage],
])('%s group price', (_name, Page) => {
  it('shows the live group price to a signed-in visitor', async () => {
    mockUser = { uid: 'u1' };
    render(<Page />);
    expect((await screen.findAllByText(/\$24/)).length).toBeGreaterThan(0);
    noOldPrice();
  });

  it('shows no made-up number to a signed-out visitor', () => {
    render(<Page />);
    noOldPrice();
    expect(document.body.textContent).not.toMatch(/\$24/);
    // The callable needs a signed-in user.
    expect(mockCallables.getGroupSubscriptionPrice).not.toHaveBeenCalled();
  });

  it('shows no number when the price cannot be loaded', async () => {
    mockUser = { uid: 'u1' };
    mockCallables.getGroupSubscriptionPrice.mockImplementation(() =>
      Promise.reject(new Error('offline')),
    );
    render(<Page />);
    await waitFor(() => expect(mockCallables.getGroupSubscriptionPrice).toHaveBeenCalled());
    // let the rejected load settle
    await new Promise((r) => setTimeout(r, 0));
    noOldPrice();
    expect(document.body.textContent).not.toMatch(/\$24/);
  });
});
