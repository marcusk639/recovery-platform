/**
 * connectRefreshTokens/{sha256(token)}: the single-use tokens that let a
 * signed-out browser refresh a house's Stripe onboarding link (functions
 * util/connectRefreshTokens.ts, S12). Server-only: a client that could read,
 * list or write one could mint onboarding links for a house's Stripe account,
 * so every client is refused, the house owner included.
 *
 * Requires the Firestore emulator (FIRESTORE_EMULATOR_HOST, set by
 * `firebase emulators:exec`).
 */
import {
  initializeTestEnvironment,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
const TOKEN_DOC = `connectRefreshTokens/${'a'.repeat(64)}`;
const GRANT = { houseId: 'house-1', stripeAccountId: 'acct_1', issuedBy: 'owner-1' };

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'rats-connect-refresh-tokens-rules-test',
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8'),
      host: HOST,
      port: Number(PORT),
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), TOKEN_DOC), GRANT);
  });
});

const owner = () =>
  testEnv
    .authenticatedContext('owner-1', { superAdmin: ['house-1'], admin: ['house-1'] })
    .firestore();

describe('connectRefreshTokens — server-only', () => {
  it('the house owner cannot read a token grant', async () => {
    await assertFails(getDoc(doc(owner(), TOKEN_DOC)));
  });

  it('the house owner cannot list token grants', async () => {
    await assertFails(getDocs(collection(owner(), 'connectRefreshTokens')));
  });

  it('the house owner cannot write or delete a token grant', async () => {
    await assertFails(setDoc(doc(owner(), `connectRefreshTokens/${'b'.repeat(64)}`), GRANT));
    await assertFails(deleteDoc(doc(owner(), TOKEN_DOC)));
  });

  it('a resident of the house cannot read a token grant', async () => {
    const resident = testEnv.authenticatedContext('resident-1', { guest: ['house-1'] }).firestore();
    await assertFails(getDoc(doc(resident, TOKEN_DOC)));
  });

  it('a signed-out caller cannot read or write a token grant', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, TOKEN_DOC)));
    await assertFails(setDoc(doc(anon, `connectRefreshTokens/${'c'.repeat(64)}`), GRANT));
  });
});
