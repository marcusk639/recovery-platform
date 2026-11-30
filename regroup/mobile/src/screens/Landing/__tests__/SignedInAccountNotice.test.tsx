/**
 * AA-30: an account with no role (no resident, staff or operator record)
 * lands on the landing screen still signed in. It gets told so, and can sign
 * out, the same way the paywall and the setup panels sign out.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import SignedInAccountNotice from '../SignedInAccountNotice';

const mockDispatch = jest.fn();
let mockUser: Record<string, unknown> | null = null;
jest.mock('../../../state/store', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (select: (s: unknown) => unknown) => select({ user: { user: mockUser } }),
}));

const mockLogoutAction = { type: 'user/logout' };
jest.mock('../../../state/slices/userSlice', () => ({
  logout: () => mockLogoutAction,
}));

describe('SignedInAccountNotice', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUser = null;
  });

  it('tells a signed-in account with no role that it is signed in, and signs it out', () => {
    mockUser = { uid: 'u1', isAnonymous: false, email: 'r@x.com' };
    const { getByTestId, getByText } = render(<SignedInAccountNotice />);

    expect(getByTestId('landing-signed-in-notice')).toBeTruthy();
    expect(getByText(/r@x\.com/)).toBeTruthy();
    fireEvent.press(getByTestId('landing-sign-out'));
    expect(mockDispatch).toHaveBeenCalledWith(mockLogoutAction);
  });

  it('shows nothing for the anonymous session', () => {
    mockUser = { uid: 'anon-1', isAnonymous: true };
    const { queryByTestId } = render(<SignedInAccountNotice />);
    expect(queryByTestId('landing-signed-in-notice')).toBeNull();
  });

  // A sign-in with a role resets away from the landing screen a moment later
  // (signedInNavigation); the notice must not flash for it meanwhile.
  it.each([
    ['a resident', { isGuest: true }],
    ['staff', { isAdmin: true }],
    ['an owner', { isSuperAdmin: true }],
    ['an operator mid-setup', { potentialSuperAdmin: true }],
  ])('shows nothing for %s', (_label, role) => {
    mockUser = { uid: 'u1', isAnonymous: false, email: 'r@x.com', ...role };
    const { queryByTestId } = render(<SignedInAccountNotice />);
    expect(queryByTestId('landing-signed-in-notice')).toBeNull();
  });

  // getUserState routes this account to the landing screen (NO_USER):
  // isSuperAdmin is written once setup completes, so the signup-time flag
  // alone is no role here.
  it('shows the notice for potentialSuperAdmin once setup completed without isSuperAdmin', () => {
    mockUser = {
      uid: 'u1',
      isAnonymous: false,
      email: 'r@x.com',
      potentialSuperAdmin: true,
      orgSetupCompleted: true,
    };
    const { getByTestId } = render(<SignedInAccountNotice />);
    expect(getByTestId('landing-signed-in-notice')).toBeTruthy();
  });

  it('shows nothing with no user', () => {
    const { queryByTestId } = render(<SignedInAccountNotice />);
    expect(queryByTestId('landing-signed-in-notice')).toBeNull();
  });

  it('still offers sign-out when the account has no email', () => {
    mockUser = { uid: 'u1', isAnonymous: false };
    const { getByTestId, queryByText } = render(<SignedInAccountNotice />);
    expect(getByTestId('landing-sign-out')).toBeTruthy();
    expect(queryByText(/undefined/)).toBeNull();
  });
});
