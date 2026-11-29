/**
 * AA-30: the role-less test shared by getUserState (NO_USER) and the landing
 * screen's SignedInAccountNotice.
 */
import { isRolelessSignedIn } from '../rolelessAccount';

describe('isRolelessSignedIn', () => {
  it('is true for a signed-in account with no role', () => {
    expect(isRolelessSignedIn({ isAnonymous: false })).toBe(true);
    expect(
      isRolelessSignedIn({
        isAnonymous: false,
        isGuest: false,
        isAdmin: false,
        isSuperAdmin: false,
        potentialSuperAdmin: false,
      }),
    ).toBe(true);
  });

  // isSuperAdmin is written once operator setup completes, so the signup-time
  // flag with setup completed and no isSuperAdmin is no role.
  it('is true for potentialSuperAdmin once setup completed without isSuperAdmin', () => {
    expect(
      isRolelessSignedIn({
        isAnonymous: false,
        potentialSuperAdmin: true,
        orgSetupCompleted: true,
      }),
    ).toBe(true);
  });

  it('is false with no user', () => {
    expect(isRolelessSignedIn(null)).toBe(false);
    expect(isRolelessSignedIn(undefined)).toBe(false);
  });

  it('is false for the anonymous session', () => {
    expect(isRolelessSignedIn({ isAnonymous: true })).toBe(false);
  });

  it.each([
    ['a resident', { isGuest: true }],
    ['staff', { isAdmin: true }],
    ['an owner', { isSuperAdmin: true }],
    ['an operator mid-setup', { potentialSuperAdmin: true }],
    [
      'an operator mid-setup (setup flag false)',
      { potentialSuperAdmin: true, orgSetupCompleted: false },
    ],
  ])('is false for %s', (_label, role) => {
    expect(isRolelessSignedIn({ isAnonymous: false, ...role })).toBe(false);
  });
});
