import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

jest.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve({}) }));
jest.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }) => <>{children}</>,
  CardElement: () => <div />,
  useStripe: () => ({}),
  useElements: () => ({}),
}));

const mockCallables = {};
jest.mock('firebase/functions', () => ({
  getFunctions: () => ({}),
  httpsCallable: (_fns, name) => (data) =>
    (mockCallables[name] || (() => Promise.resolve({ data: {} })))(data),
}));
jest.mock('firebase/auth', () => ({
  onAuthStateChanged: (_auth, callback) => {
    callback({ uid: 'u1' });
    return () => {};
  },
}));
jest.mock('../../lib/firebase', () => ({ auth: {}, functions: {} }));
jest.mock('react-router-dom', () => ({
  useParams: () => ({ id: 'g1' }),
  useNavigate: () => jest.fn(),
  Link: ({ to, children }) => <a href={to}>{children}</a>,
}));

const ClaimGroupPage = require('../ClaimGroupPage').default;

describe('ClaimGroupPage — already claimed', () => {
  it('tells the user how to reach support', async () => {
    mockCallables.getPublicGroupProfile = () =>
      Promise.resolve({ data: { id: 'g1', name: 'Tuesday Group', isClaimed: true } });
    render(<ClaimGroupPage />);
    await screen.findByText('This group is already claimed');
    const link = screen.getByRole('link', { name: 'admin@regroup-app.com' });
    expect(link).toHaveAttribute('href', 'mailto:admin@regroup-app.com');
  });
});
