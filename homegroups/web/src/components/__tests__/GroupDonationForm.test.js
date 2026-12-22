import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// When Stripe can't load, the card form is dead (Stripe hooks return null and
// the button stays disabled); the form must say why instead.

jest.mock('@stripe/stripe-js', () => ({
  loadStripe: () => Promise.resolve({}),
}));
jest.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }) => <>{children}</>,
  CardElement: () => <div data-testid="card-element" />,
  useStripe: () => null,
  useElements: () => null,
}));

// The publishable-key callable fails; any other callable is never reached.
jest.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: () => () => Promise.reject(new Error('offline')),
}));
jest.mock('firebase/auth', () => ({ getAuth: () => ({ currentUser: null }) }));
jest.mock('../../lib/firebase', () => ({ app: {} }));
jest.mock('../../lib/logger', () => ({
  logger: { warn: () => {}, error: () => {} },
}));

const GroupDonationForm = require('../GroupDonationForm').default;
const { STRIPE_UNAVAILABLE_MESSAGE } = require('../../lib/stripeClient');

it('says payments are unavailable when Stripe fails to load', async () => {
  render(<GroupDonationForm groupId="g1" groupName="Tuesday Group" />);
  expect(await screen.findByText(STRIPE_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Donate/ })).toBeDisabled();
});
