/**
 * Firestore Security Rules Tests — push tokens (M8)
 *
 * Logout takes this device's FCM token off users/{uid}.messagingToken with
 * arrayRemove (mobile services/pushTokenRelease.ts) before signing out, so
 * the rules must let a user do that to their own doc, the App Review demo
 * account included, and nobody to anyone else's. pushTokenClaims is the
 * server backstop's record (functions users/pushTokenClaims.ts): no client
 * access.
 *
 * Requires the Firestore emulator on port 8080:
 *   cd firebase && firebase emulators:start --only firestore
 *   npx jest --config jest.config.rules.js firebase/__tests__/messagingToken.rules.test.ts
 */

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { arrayRemove, arrayUnion, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const PROJECT_ID = 'rats-messaging-token-rules-test';
const RULES_PATH = path.resolve(__dirname, '../firestore.rules');

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(RULES_PATH, 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const uid of ['alice', 'bob', 'demoUser']) {
      await setDoc(doc(db, `users/${uid}`), {
        id: uid,
        email: `${uid}@example.com`,
        messagingToken: [`${uid}-phone`, `${uid}-tablet`],
        subscriptionMetadata: { status: 'active', houses: {} },
      });
    }
    await setDoc(doc(db, 'pushTokenClaims/abc'), { uid: 'alice', claimedAtMs: 1 });
  });
});

const as = (uid: string, claims: Record<string, unknown> = {}) =>
  testEnv.authenticatedContext(uid, claims).firestore();

describe('users/{uid}.messagingToken', () => {
  it("lets a user remove a token from their own doc (logout)", async () => {
    await assertSucceeds(
      updateDoc(doc(as('alice'), 'users/alice'), { messagingToken: arrayRemove('alice-phone') }),
    );
  });

  it('lets a user add a token to their own doc (sign-in)', async () => {
    await assertSucceeds(
      updateDoc(doc(as('alice'), 'users/alice'), { messagingToken: arrayUnion('new-phone') }),
    );
  });

  it('lets the demo account remove its own token', async () => {
    await assertSucceeds(
      updateDoc(doc(as('demoUser', { demo: true }), 'users/demoUser'), {
        messagingToken: arrayRemove('demoUser-phone'),
      }),
    );
  });

  it("refuses removing or adding a token on someone else's doc", async () => {
    await assertFails(
      updateDoc(doc(as('alice'), 'users/bob'), { messagingToken: arrayRemove('bob-phone') }),
    );
    await assertFails(
      updateDoc(doc(as('alice'), 'users/bob'), { messagingToken: arrayUnion('alice-phone') }),
    );
  });

  it('refuses a signed-out removal', async () => {
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(
      updateDoc(doc(anon, 'users/alice'), { messagingToken: arrayRemove('alice-phone') }),
    );
  });
});

describe('pushTokenClaims (server-only)', () => {
  it('refuses every client read and write', async () => {
    await assertFails(getDoc(doc(as('alice'), 'pushTokenClaims/abc')));
    await assertFails(setDoc(doc(as('alice'), 'pushTokenClaims/abc'), { uid: 'alice' }));
    await assertFails(setDoc(doc(as('bob'), 'pushTokenClaims/new'), { uid: 'bob', claimedAtMs: 9 }));
  });
});
