/**
 * Firestore Security Rules Tests — newsletter sign-ups are server-only (OD-11, D6)
 *
 * newsletter-subscribers/{docId} holds visitors' emails, written by the
 * server's newsletter callable (Admin SDK); no client reads or writes it.
 * The old web form's write to subscriptions/emails (subscription.service
 * pushEmail: update with arrayUnion) stays refused under D6.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js newsletterSubscribers"
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
let testEnv: RulesTestEnvironment;

const clients = () =>
  [
    ['signed out', testEnv.unauthenticatedContext().firestore()],
    ['signed in', testEnv.authenticatedContext('visitor').firestore()],
    [
      'a house owner',
      testEnv.authenticatedContext('owner', { superAdmin: { h1: true } }).firestore(),
    ],
  ] as const;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-newsletter-subscribers-rules',
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8'),
      host: HOST,
      port: Number(PORT),
    },
  });
});
afterAll(() => testEnv.cleanup());
beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), 'newsletter-subscribers/s1'), {
      email: 'someone@example.com',
    });
    await setDoc(doc(ctx.firestore(), 'subscriptions/emails'), { emails: [] });
  });
});

describe('newsletter-subscribers is server-only (OD-11)', () => {
  it.each([0, 1, 2])('client %i cannot read a sign-up or list them', async (i) => {
    const [, store] = clients()[i];
    await assertFails(getDoc(doc(store, 'newsletter-subscribers/s1')));
    await assertFails(getDocs(collection(store, 'newsletter-subscribers')));
  });

  it.each([0, 1, 2])('client %i cannot create, update or delete one', async (i) => {
    const [, store] = clients()[i];
    await assertFails(
      setDoc(doc(store, 'newsletter-subscribers/new'), { email: 'me@example.com' }),
    );
    await assertFails(
      updateDoc(doc(store, 'newsletter-subscribers/s1'), { email: 'me@example.com' }),
    );
    await assertFails(deleteDoc(doc(store, 'newsletter-subscribers/s1')));
  });

  it('the server (rules bypassed) still reads it', () =>
    testEnv.withSecurityRulesDisabled((ctx) =>
      assertSucceeds(getDoc(doc(ctx.firestore(), 'newsletter-subscribers/s1'))),
    ));
});

describe('subscriptions/emails refuses the old web form write (D6)', () => {
  it.each([0, 1, 2])('client %i cannot arrayUnion an email into it', async (i) => {
    const [, store] = clients()[i];
    await assertFails(
      updateDoc(doc(store, 'subscriptions/emails'), { emails: arrayUnion('me@example.com') }),
    );
  });

  it('a signed-in client cannot create it either', () =>
    assertFails(
      setDoc(doc(testEnv.authenticatedContext('visitor').firestore(), 'subscriptions/emails2'), {
        emails: ['me@example.com'],
      }),
    ));
});
