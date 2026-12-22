/**
 * Shared setup and fixtures for the users/{uid} role and onboarding flag rules
 * tests (userRoleFlags.rules.test.ts, userRoleFlagsUpdates.rules.test.ts).
 * Each test file gets its own copy of this module, so `testEnv` is per file.
 */
import { initializeTestEnvironment, RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';
const RULES_PATH = path.resolve(__dirname, '../firestore.rules');
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
export const HOUSE = 'house1';

let testEnv: RulesTestEnvironment;

/** A signed-up account's doc (mobile convertFirebaseUserToRatsUser shape). */
export const accountDoc = (uid: string, overrides: Record<string, unknown> = {}) => ({
  uid,
  id: uid,
  email: `${uid}@example.com`,
  firstName: 'Test',
  lastName: 'User',
  isGuest: false,
  isAdmin: false,
  isSuperAdmin: false,
  isManager: false,
  potentialSuperAdmin: false,
  houseId: '',
  guestId: '',
  adminId: '',
  emailVerified: true,
  isAnonymous: false,
  orgSetupCompleted: false,
  houseAccountVerified: false,
  houseCode: '',
  termsOfService: true,
  keepUpdated: false,
  subscriptionMetadata: { status: '', customerId: '', subscriptionId: '', houses: {} },
  ...overrides,
});

export const omit = (o: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/**
 * The doc an anonymous session writes (userSlice anonymouslyLogin ->
 * createAnonUser): the native Firebase user, with no role or onboarding flags.
 */
export const anonymousDoc = (uid: string) => ({
  uid,
  id: uid,
  email: null,
  emailVerified: false,
  isAnonymous: true,
  displayName: null,
  phoneNumber: null,
  photoURL: null,
  providerData: [],
  providerId: 'firebase',
  tenantId: null,
});

/**
 * Sign-up's whole-doc write over the anonymous doc, built as SignUpForm builds
 * it: a clone of the anonymous user, then mapValuesToUser (potentialSuperAdmin
 * only when the sign-up role is superAdmin, orgSetupCompleted false), then
 * handleUserInvitation (overrides), then convertFirebaseUserToRatsUser. No
 * isSuperAdmin and no subscriptionMetadata: the anonymous user had neither.
 */
export const conversionDoc = (uid: string, overrides: Record<string, unknown> = {}) => ({
  ...anonymousDoc(uid),
  email: `${uid}@example.com`,
  termsOfService: true,
  keepUpdated: false,
  orgSetupCompleted: false,
  firstName: 'Test',
  lastName: 'User',
  ...overrides,
  emailVerified: true,
  phoneNumber: '',
  isAdmin: false,
  isManager: false,
  houseAccountVerified: false,
  houseCode: '',
  isAnonymous: false,
});

/** The doc autoLogin creates for a signed-in user with none (convertFirebaseUserToRatsUser({}, ...)). */
export const autoLoginDoc = (uid: string, isAnonymous: boolean) => ({
  uid,
  id: uid,
  email: isAnonymous ? '' : `${uid}@example.com`,
  emailVerified: true,
  phoneNumber: '',
  isAdmin: false,
  isManager: false,
  houseAccountVerified: false,
  houseCode: '',
  isAnonymous,
});

export const anonymousSession = { firebase: { sign_in_provider: 'anonymous' } };
export const passwordSession = { firebase: { sign_in_provider: 'password' } };

export const seed = (docPath: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), docPath), data));

export const as = (uid: string, claims: Record<string, unknown> = {}) =>
  testEnv.authenticatedContext(uid, claims).firestore();

/** Registers the emulator lifecycle and the seed every test starts from. */
export function useUserRoleFlagsRules(projectId: string): void {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId,
      firestore: { rules: fs.readFileSync(RULES_PATH, 'utf8'), host: HOST, port: Number(PORT) },
    });
  });
  afterAll(async () => {
    await testEnv.cleanup();
  });
  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seed('users/anon', anonymousDoc('anon'));
    await seed('users/existing', accountDoc('existing'));
    await seed(
      'users/operator',
      accountDoc('operator', {
        potentialSuperAdmin: true,
        isSuperAdmin: true,
        isAdmin: true,
        orgSetupCompleted: true,
      }),
    );
  });
}
