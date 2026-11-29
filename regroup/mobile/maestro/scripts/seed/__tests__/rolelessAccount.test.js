/**
 * The role-less account must hold no role anywhere, or the app routes it away
 * from the landing screen and landing-signed-in-sign-out.yaml proves nothing.
 */
const { rolelessAccount } = require('../rolelessAccount');

describe('rolelessAccount (landing-signed-in-sign-out.yaml)', () => {
  const a = rolelessAccount();

  it('is a test account with no claims', () => {
    expect(a.email).toMatch(/@rats-e2e\.com$/);
    expect(a.claims).toEqual({});
  });

  it('has no role on its users doc, so the app routes it to the landing screen', () => {
    expect(a.user).toMatchObject({
      uid: a.uid,
      isAnonymous: false,
      isGuest: false,
      isAdmin: false,
      isSuperAdmin: false,
      potentialSuperAdmin: false,
    });
    expect(a.user.houseId).toBeUndefined();
    expect(a.user.guestId).toBeUndefined();
    expect(a.user.adminId).toBeUndefined();
  });
});
