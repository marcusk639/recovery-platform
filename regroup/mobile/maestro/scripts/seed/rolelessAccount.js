/**
 * An account that signed up but holds no role: no claims, no resident, staff
 * or operator record, and not a would-be operator (potentialSuperAdmin false).
 * The app routes it to the landing screen while still signed in (AA-30), for
 * landing-signed-in-sign-out.yaml. Shaped like docs.js's staff() and
 * resident() user docs, with every role flag false, no houseId and no claims.
 */
const accounts = require('../../../e2e/setup/testAccounts.json').accounts;

const ROLELESS_ID = 'no-role';

function rolelessAccount() {
  const a = accounts.find((x) => x.id === ROLELESS_ID);
  const uid = `e2e-${ROLELESS_ID}`;
  return {
    uid,
    email: a.email,
    claims: {},
    user: {
      id: uid,
      uid,
      email: a.email,
      firstName: a.firstName,
      lastName: a.lastName,
      phoneNumber: a.phone,
      isGuest: false,
      isAdmin: false,
      isSuperAdmin: false,
      potentialSuperAdmin: false,
      isAnonymous: false,
      infoEntered: false,
      orgSetupCompleted: false,
      housesOwned: [],
      subscriptionMetadata: { status: '', houses: {}, oxfordEnabled: false },
    },
  };
}

module.exports = { ROLELESS_ID, rolelessAccount };
