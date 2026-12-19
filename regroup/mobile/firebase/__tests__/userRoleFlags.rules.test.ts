/**
 * Firestore Security Rules Tests — users/{uid} role and onboarding flags
 * (XL-1, XL-12; decisions D1a and D11)
 *
 * No rule grants access from these flags (roles come from the ID token's
 * claims). The rules hold only what the apps can live with:
 *  - isSuperAdmin may be true only with a superAdmin claim;
 *  - potentialSuperAdmin may be true at create, never turned true by an update;
 *  - emailVerified, isAnonymous and orgSetupCompleted are free at create and
 *    fixed after (isAnonymous and orgSetupCompleted fed the app's paywall).
 * isAdmin, isGuest and houseId stay client-written, as on main: mobile sets
 * them before any claim exists.
 *
 * Mobile sign-up converts the anonymous session in place (same uid), and that
 * session already wrote users/{uid}, so sign-up's whole-doc setDoc is an
 * update. That conversion write (isAnonymous true -> false) counts as the
 * account's create, only from a session linked to a credential (D18:
 * sign_in_provider is not 'anonymous').
 *
 * Fixtures follow the write sites: mobile services/users.tsx createUser +
 * convertFirebaseUserToRatsUser, util/user.ts mapValuesToUser, screens/SignUp/
 * SignUpForm.tsx handleUserInvitation, state/slices/userSlice.ts
 * anonymouslyLogin (createAnonUser) and initialSignUp, services/
 * invitationMembership.ts buildInvitationMembership, services/users.tsx
 * updateOptionalInfo; web services/auth createUser(createSuperAdmin(...)).
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js userRoleFlags"
 */

import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  HOUSE,
  accountDoc,
  anonymousDoc,
  conversionDoc,
  autoLoginDoc,
  anonymousSession,
  passwordSession,
  seed,
  as,
  useUserRoleFlagsRules,
} from './userRoleFlagsRulesHarness';

useUserRoleFlagsRules('rats-user-role-flags-rules-test');

describe('mobile sign-up from the anonymous session (an update of its doc)', () => {
  it('operator sign-up: potentialSuperAdmin true, emailVerified true, isAnonymous false', () =>
    assertSucceeds(
      setDoc(
        doc(as('anon', passwordSession), 'users/anon'),
        conversionDoc('anon', { potentialSuperAdmin: true, orgSetupCompleted: false }),
      ),
    ));

  it('invited resident sign-up: isGuest and houseId set before any claim', () =>
    assertSucceeds(
      setDoc(
        doc(as('anon', passwordSession), 'users/anon'),
        conversionDoc('anon', { isGuest: true, houseId: HOUSE, email: 'invitee@example.com' }),
      ),
    ));

  it('plain sign-up with no sign-up role (potentialSuperAdmin absent)', () =>
    assertSucceeds(setDoc(doc(as('anon', passwordSession), 'users/anon'), conversionDoc('anon'))));

  it('the anonymous doc from autoLogin (emailVerified already true) converts too', async () => {
    await seed('users/anon', autoLoginDoc('anon', true));
    await assertSucceeds(
      setDoc(
        doc(as('anon', passwordSession), 'users/anon'),
        conversionDoc('anon', { potentialSuperAdmin: true }),
      ),
    );
  });

  it('Landing role pick on the anonymous doc (isAdmin), then sign-up', async () => {
    await assertSucceeds(
      updateDoc(doc(as('anon', anonymousSession), 'users/anon'), { isAdmin: true }),
    );
    await assertSucceeds(
      setDoc(
        doc(as('anon', passwordSession), 'users/anon'),
        conversionDoc('anon', { potentialSuperAdmin: true }),
      ),
    );
  });

  it('BLOCKS a sign-up write that claims isSuperAdmin without the claim', () =>
    assertFails(
      setDoc(
        doc(as('anon', passwordSession), 'users/anon'),
        conversionDoc('anon', { isSuperAdmin: true }),
      ),
    ));

  // The apps sign up with email/password only (EmailAuthProvider + linkWithCredential,
  // services/users.tsx); the others pin that a future provider is not refused.
  it.each(['password', 'phone', 'google.com', 'apple.com', 'custom'])(
    'the sign-up conversion passes for a session linked through %s',
    (provider) =>
      assertSucceeds(
        setDoc(
          doc(as('anon', { firebase: { sign_in_provider: provider } }), 'users/anon'),
          conversionDoc('anon', { potentialSuperAdmin: true }),
        ),
      ),
  );

  it('BLOCKS the same sign-up write from a still-anonymous session (D18: no credential linked)', () =>
    assertFails(
      setDoc(
        doc(as('anon', anonymousSession), 'users/anon'),
        conversionDoc('anon', { potentialSuperAdmin: true, orgSetupCompleted: false }),
      ),
    ));

  it('BLOCKS the sign-up write from a token with no sign-in provider', () =>
    assertFails(setDoc(doc(as('anon', { firebase: {} }), 'users/anon'), conversionDoc('anon'))));

  it('BLOCKS changing emailVerified on an anonymous doc without converting it', () =>
    assertFails(
      updateDoc(doc(as('anon', anonymousSession), 'users/anon'), { emailVerified: true }),
    ));

  it('BLOCKS setting potentialSuperAdmin on an anonymous doc without converting it', () =>
    assertFails(
      updateDoc(doc(as('anon', anonymousSession), 'users/anon'), { potentialSuperAdmin: true }),
    ));
});

describe('creating the doc', () => {
  it('an anonymous session creates its doc with isAnonymous true (anonymouslyLogin)', () =>
    assertSucceeds(
      setDoc(doc(as('newAnon', anonymousSession), 'users/newAnon'), anonymousDoc('newAnon')),
    ));

  it('autoLogin creates a missing doc for an anonymous session', () =>
    assertSucceeds(
      setDoc(doc(as('newAnon', anonymousSession), 'users/newAnon'), autoLoginDoc('newAnon', true)),
    ));

  it('autoLogin creates a missing doc for a signed-in account', () =>
    assertSucceeds(
      setDoc(doc(as('newUser', passwordSession), 'users/newUser'), autoLoginDoc('newUser', false)),
    ));

  it('BLOCKS a signed-in account creating its doc as anonymous (a sign-up conversion held back)', () =>
    assertFails(
      setDoc(doc(as('newUser', passwordSession), 'users/newUser'), autoLoginDoc('newUser', true)),
    ));

  it('web sign-up as lane-web ships it (createSuperAdmin: isSuperAdmin false, potentialSuperAdmin and emailVerified true)', () =>
    assertSucceeds(
      setDoc(doc(as('webOperator', passwordSession), 'users/webOperator'), {
        ...accountDoc('webOperator', {
          isSuperAdmin: false,
          potentialSuperAdmin: true,
          emailVerified: true,
        }),
        subscriptionMetadata: {
          subscriptionId: '',
          currentPeriodEnd: 0,
          status: '',
          customerId: '',
          items: { guestItemId: '', houseItemId: '' },
          houses: {},
        },
      }),
    ));

  it('BLOCKS isSuperAdmin set to a truthy non-boolean without the claim', () =>
    assertFails(
      setDoc(doc(as('newUser'), 'users/newUser'), accountDoc('newUser', { isSuperAdmin: 1 })),
    ));

  it('BLOCKS isSuperAdmin true with an empty superAdmin claim map', () =>
    assertFails(
      setDoc(
        doc(as('newUser', { superAdmin: {} }), 'users/newUser'),
        accountDoc('newUser', { isSuperAdmin: true }),
      ),
    ));

  it('BLOCKS the old web sign-up shape (isSuperAdmin true with no claim)', () =>
    assertFails(
      setDoc(
        doc(as('webOperator'), 'users/webOperator'),
        accountDoc('webOperator', { isSuperAdmin: true, potentialSuperAdmin: true }),
      ),
    ));

  it('mobile operator sign-up without an anonymous doc: potentialSuperAdmin and emailVerified true', () =>
    assertSucceeds(
      setDoc(
        doc(as('newOperator'), 'users/newOperator'),
        accountDoc('newOperator', { potentialSuperAdmin: true, emailVerified: true }),
      ),
    ));

  it('isAdmin, isGuest and houseId stay unconstrained at create', () =>
    assertSucceeds(
      setDoc(
        doc(as('newUser'), 'users/newUser'),
        accountDoc('newUser', { isAdmin: true, isGuest: true, houseId: HOUSE }),
      ),
    ));

  it('isSuperAdmin true is allowed with a superAdmin claim', () =>
    assertSucceeds(
      setDoc(
        doc(as('newOwner', { superAdmin: { [HOUSE]: true } }), 'users/newOwner'),
        accountDoc('newOwner', { isSuperAdmin: true }),
      ),
    ));
});
