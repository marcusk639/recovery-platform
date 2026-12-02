/**
 * Firestore Security Rules Tests — push tokens (M8)
 *
 * Logout takes this device's FCM token off users/{uid}.messagingToken with
 * arrayRemove (mobile services/pushTokenRelease.ts) before signing out, so
 * the rules must let a user do that to their own doc, the App Review demo
 * account included, and nobody to anyone else's.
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
import {
  arrayRemove,
  arrayUnion,
  deleteField,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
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
  });
});

const as = (uid: string, claims: Record<string, unknown> = {}) =>
  testEnv.authenticatedContext(uid, claims).firestore();

describe('users/{uid}.messagingToken', () => {
  it('lets a user remove a token from their own doc (logout)', async () => {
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

  // messagingTokenAddedAt tells the server backstop which account registered
  // a token last, so a client may only stamp it with the server's time.
  it('lets a user stamp messagingTokenAddedAt with the server time when adding a token', async () => {
    await assertSucceeds(
      updateDoc(doc(as('alice'), 'users/alice'), {
        messagingToken: arrayUnion('new-phone'),
        messagingTokenAddedAt: serverTimestamp(),
      }),
    );
  });

  // Sign-up converts the anonymous session with a whole-doc setDoc of the
  // app's copy of the user (services/users.tsx createUser), which never
  // carries the stamp, so the write drops it. Dropping it must not be refused.
  it('lets an owner write their doc without the stamp (whole-doc setDoc, or deleteField)', async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'users/alice'), {
        messagingTokenAddedAt: Timestamp.fromMillis(Date.now() - 60_000),
      });
    });
    await assertSucceeds(
      setDoc(doc(as('alice'), 'users/alice'), {
        id: 'alice',
        email: 'alice@example.com',
        messagingToken: [],
        subscriptionMetadata: { status: 'active', houses: {} },
      }),
    );

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'users/bob'), {
        messagingTokenAddedAt: Timestamp.fromMillis(Date.now() - 60_000),
      });
    });
    await assertSucceeds(
      updateDoc(doc(as('bob'), 'users/bob'), { messagingTokenAddedAt: deleteField() }),
    );
  });

  // A profile save writes the app's copy of the user, whose stamp is the one
  // read at login; the server's copy has been re-stamped since. An older
  // stamp only makes the writer's own doc easier for the backstop to strip.
  it('lets an owner echo an older stamp from a stale copy of their doc', async () => {
    const readAtLogin = Timestamp.fromMillis(Date.now() - 60 * 60 * 1000);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(doc(ctx.firestore(), 'users/alice'), {
        messagingTokenAddedAt: Timestamp.fromMillis(Date.now() - 60_000),
      });
    });
    await assertSucceeds(
      updateDoc(doc(as('alice'), 'users/alice'), {
        firstName: 'Alice',
        messagingTokenAddedAt: readAtLogin,
      }),
    );
    await assertFails(
      updateDoc(doc(as('alice'), 'users/alice'), { messagingTokenAddedAt: 'not-a-time' }),
    );
  });

  it('refuses a messagingTokenAddedAt later than the server time, on update and on create', async () => {
    const future = Timestamp.fromMillis(Date.now() + 365 * 24 * 60 * 60 * 1000);
    await assertFails(
      updateDoc(doc(as('alice'), 'users/alice'), {
        messagingToken: arrayUnion('new-phone'),
        messagingTokenAddedAt: future,
      }),
    );
    await assertFails(
      setDoc(doc(as('carol'), 'users/carol'), {
        id: 'carol',
        messagingToken: ['carol-phone'],
        messagingTokenAddedAt: future,
      }),
    );
    await assertSucceeds(
      setDoc(doc(as('dave'), 'users/dave'), {
        id: 'dave',
        messagingToken: ['dave-phone'],
        messagingTokenAddedAt: serverTimestamp(),
      }),
    );
  });

  // The server backstop takes a token off any account that holds it when
  // another registers it (functions users/pushTokenClaims.ts), so tokens
  // must stay unreadable to other accounts, signed in or not.
  it("never lets another account read a user's tokens", async () => {
    await assertFails(getDoc(doc(as('bob'), 'users/alice')));
    await assertFails(getDoc(doc(testEnv.unauthenticatedContext().firestore(), 'users/alice')));
    await assertSucceeds(getDoc(doc(as('alice'), 'users/alice')));
  });
});
