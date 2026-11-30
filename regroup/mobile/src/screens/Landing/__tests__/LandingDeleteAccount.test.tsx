/**
 * AA-30 (owner, 2026-11-29): an account with no role (e.g. a resident whose
 * invitation was for another email) is left signed in on the landing screen.
 * It can delete the account from there (App Store 5.1.1(v)); the landing
 * screen is shown only to signed-out, anonymous and role-less sessions, so a
 * non-anonymous account here never has a role.
 */
import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import LandingDeleteAccount from '../LandingDeleteAccount';
import { Routes } from '../../../navigation/types';
import { auth as mockAuth } from '../../../../firebase-setup';

const auth = mockAuth as { currentUser: unknown };

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

let mockUser: { id: string; isAnonymous: boolean } | null = null;
jest.mock('../../../state/store', () => ({
  useAppSelector: (select: (s: unknown) => unknown) => select({ user: { user: mockUser } }),
}));

const signInAs = (user: { uid: string; isAnonymous: boolean; email?: string } | null) => {
  mockUser = user ? { id: user.uid, isAnonymous: user.isAnonymous } : null;
  auth.currentUser = user;
};

describe('LandingDeleteAccount', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => signInAs(null));

  it('opens the existing Delete account screen for a signed-in account with no role', () => {
    signInAs({ uid: 'u1', isAnonymous: false, email: 'someone@example.com' });
    const screen = render(<LandingDeleteAccount />);
    fireEvent.press(screen.getByTestId('landing-delete-account'));
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith(Routes.DeleteAccount);
  });

  it('labels the link plainly', () => {
    signInAs({ uid: 'u1', isAnonymous: false, email: 'someone@example.com' });
    const screen = render(<LandingDeleteAccount />);
    expect(screen.getByText('Delete account')).toBeTruthy();
  });

  it('shows nothing to the anonymous session', () => {
    signInAs({ uid: 'anon-1', isAnonymous: true });
    const screen = render(<LandingDeleteAccount />);
    expect(screen.queryByTestId('landing-delete-account')).toBeNull();
  });

  it('shows nothing when nobody is signed in', () => {
    signInAs(null);
    const screen = render(<LandingDeleteAccount />);
    expect(screen.queryByTestId('landing-delete-account')).toBeNull();
  });

  it('shows nothing to an account without an email (deletion re-checks the password)', () => {
    signInAs({ uid: 'u2', isAnonymous: false });
    const screen = render(<LandingDeleteAccount />);
    expect(screen.queryByTestId('landing-delete-account')).toBeNull();
  });
});
