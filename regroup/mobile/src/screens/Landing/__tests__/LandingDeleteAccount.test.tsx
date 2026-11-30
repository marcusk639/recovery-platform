/**
 * AA-30 (owner, 2026-11-29): an account with no role (e.g. a resident whose
 * invitation was for another email) is left signed in on the landing screen.
 * It can delete the account from there (App Store 5.1.1(v)). The link is
 * gated on isRolelessSignedIn, the test getUserState's NO_USER uses, so a
 * sign-in with a role never sees it.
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

let mockUser: Record<string, unknown> | null = null;
jest.mock('../../../state/store', () => ({
  useAppSelector: (select: (s: unknown) => unknown) => select({ user: { user: mockUser } }),
}));

const signInAs = (
  user: { uid: string; isAnonymous: boolean; email?: string } | null,
  role: Record<string, unknown> = {},
) => {
  mockUser = user ? { id: user.uid, isAnonymous: user.isAnonymous, ...role } : null;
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

  // A sign-in with a role is reset away from the landing screen a moment
  // later; the link must not show meanwhile.
  it.each([
    ['a resident', { isGuest: true }],
    ['staff', { isAdmin: true }],
    ['an owner', { isSuperAdmin: true }],
    ['an operator mid-setup', { potentialSuperAdmin: true, orgSetupCompleted: false }],
  ])('shows nothing to %s', (_label, role) => {
    signInAs({ uid: 'u1', isAnonymous: false, email: 'someone@example.com' }, role);
    const screen = render(<LandingDeleteAccount />);
    expect(screen.queryByTestId('landing-delete-account')).toBeNull();
  });

  it('shows the link for potentialSuperAdmin once setup completed without isSuperAdmin', () => {
    signInAs(
      { uid: 'u1', isAnonymous: false, email: 'someone@example.com' },
      { potentialSuperAdmin: true, orgSetupCompleted: true },
    );
    const screen = render(<LandingDeleteAccount />);
    expect(screen.getByTestId('landing-delete-account')).toBeTruthy();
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
