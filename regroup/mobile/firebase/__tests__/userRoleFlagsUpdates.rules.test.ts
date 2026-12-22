/**
 * Firestore Security Rules Tests — users/{uid} role and onboarding flags:
 * later updates by a signed-up account. The rules and fixtures are described in
 * userRoleFlags.rules.test.ts; the shared setup is userRoleFlagsRulesHarness.ts.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js userRoleFlags"
 */
import { assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { deleteField, doc, setDoc, updateDoc } from 'firebase/firestore';
import {
  HOUSE,
  accountDoc,
  omit,
  seed,
  as,
  useUserRoleFlagsRules,
} from './userRoleFlagsRulesHarness';

useUserRoleFlagsRules('rats-user-role-flags-updates-rules-test');

describe('later updates by a signed-up account', () => {
  it('Landing role pick: isAdmin set with no claim (initialSignUp)', () =>
    assertSucceeds(updateDoc(doc(as('existing'), 'users/existing'), { isAdmin: true })));

  it('resident invite accept: isGuest, houseId, guestId and email with no claim yet', () =>
    assertSucceeds(
      updateDoc(doc(as('existing'), 'users/existing'), {
        isGuest: true,
        houseId: HOUSE,
        guestId: 'g1',
        email: 'existing@example.com',
      }),
    ));

  it('senior-peer invite accept also sets isAdmin', () =>
    assertSucceeds(
      updateDoc(doc(as('existing'), 'users/existing'), {
        isGuest: true,
        houseId: HOUSE,
        guestId: 'g1',
        isAdmin: true,
      }),
    ));

  it('admin invite accept: isAdmin and adminId', () =>
    assertSucceeds(
      updateDoc(doc(as('existing'), 'users/existing'), { isAdmin: true, adminId: 'a1' }),
    ));

  it('profile save (updateOptionalInfo) echoing every flag unchanged', () =>
    assertSucceeds(
      updateDoc(doc(as('operator', { superAdmin: { [HOUSE]: true } }), 'users/operator'), {
        ...omit(
          accountDoc('operator', {
            potentialSuperAdmin: true,
            isSuperAdmin: true,
            isAdmin: true,
            orgSetupCompleted: true,
          }),
          ['subscriptionMetadata'],
        ),
        firstName: 'New',
      }),
    ));

  it('a save that adds a flag the doc lacks, at its default false, is no change', async () => {
    await seed(
      'users/existing',
      omit(accountDoc('existing'), ['orgSetupCompleted', 'isAnonymous']),
    );
    await assertSucceeds(
      updateDoc(doc(as('existing'), 'users/existing'), {
        orgSetupCompleted: false,
        isAnonymous: false,
        firstName: 'New',
      }),
    );
  });

  it('BLOCKS making yourself a super admin without the claim', () =>
    assertFails(updateDoc(doc(as('existing'), 'users/existing'), { isSuperAdmin: true })));

  it('allows setting isSuperAdmin with the superAdmin claim', () =>
    assertSucceeds(
      updateDoc(doc(as('existing', { superAdmin: { [HOUSE]: true } }), 'users/existing'), {
        isSuperAdmin: true,
      }),
    ));

  it('BLOCKS turning potentialSuperAdmin true by an update', () =>
    assertFails(updateDoc(doc(as('existing'), 'users/existing'), { potentialSuperAdmin: true })));

  it('BLOCKS turning potentialSuperAdmin truthy with a non-boolean', () =>
    assertFails(updateDoc(doc(as('existing'), 'users/existing'), { potentialSuperAdmin: 'yes' })));

  it('BLOCKS making yourself a super admin with a truthy non-boolean', () =>
    assertFails(updateDoc(doc(as('existing'), 'users/existing'), { isSuperAdmin: 'yes' })));

  it('allows turning potentialSuperAdmin false', () =>
    assertSucceeds(
      updateDoc(doc(as('operator', { superAdmin: { [HOUSE]: true } }), 'users/operator'), {
        potentialSuperAdmin: false,
      }),
    ));

  it('BLOCKS changing emailVerified after create', () =>
    assertFails(updateDoc(doc(as('existing'), 'users/existing'), { emailVerified: false })));

  it('BLOCKS a lapsed operator marking their doc anonymous (XL-12)', () =>
    assertFails(
      updateDoc(doc(as('operator', { superAdmin: { [HOUSE]: true } }), 'users/operator'), {
        isAnonymous: true,
      }),
    ));

  it('BLOCKS a lapsed operator clearing orgSetupCompleted (XL-12)', () =>
    assertFails(
      updateDoc(doc(as('operator', { superAdmin: { [HOUSE]: true } }), 'users/operator'), {
        orgSetupCompleted: false,
      }),
    ));

  it('BLOCKS a lapsed operator deleting orgSetupCompleted (XL-12)', () =>
    assertFails(
      updateDoc(doc(as('operator', { superAdmin: { [HOUSE]: true } }), 'users/operator'), {
        orgSetupCompleted: deleteField(),
      }),
    ));

  it('BLOCKS a client setting orgSetupCompleted (server-set at operator setup)', () =>
    assertFails(updateDoc(doc(as('existing'), 'users/existing'), { orgSetupCompleted: true })));

  it('BLOCKS re-running the sign-up conversion on a signed-up doc', () =>
    assertFails(
      setDoc(doc(as('existing'), 'users/existing'), accountDoc('existing', { isAnonymous: true })),
    ));
});
