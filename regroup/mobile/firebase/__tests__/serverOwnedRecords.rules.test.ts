/**
 * Firestore Security Rules Tests — records and house fields only the server writes
 *
 * subscriptions/{id} (decision D6): the Stripe webhooks look a record up by
 * stripeSubscriptionId and trust its userId and houseId, and no app writes
 * the collection, so every client write is refused. House admins keep read.
 *
 * houses/{id}.oxfordEnabled (D5a) and isDemoHouse (D7) join the houses update
 * rule's server-owned list: houseOxfordActive() read oxfordEnabled, and demo
 * scoping and the public house listing trust isDemoHouse.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js serverOwnedRecords"
 */

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, deleteDoc, deleteField } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const PROJECT_ID = 'rats-server-owned-records-rules-test';
const RULES_PATH = path.resolve(__dirname, '../firestore.rules');
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');

const OWNER_UID = 'houseOwner';
const ADMIN_UID = 'houseManager';
const OTHER_ADMIN_UID = 'otherHouseManager';
const HOUSE_ID = 'house123';
const OTHER_HOUSE_ID = 'house456';
const SUB_ID = 'sub_live_1';

const seededHouse = {
  id: HOUSE_ID,
  name: 'Test House',
  ownerId: OWNER_UID,
  superAdminId: OWNER_UID,
  subscriptionStatus: 'active',
  houseType: 'traditional',
  isDemoHouse: false,
};

const seededSubscription = {
  stripeSubscriptionId: SUB_ID,
  userId: OWNER_UID,
  houseId: HOUSE_ID,
  status: 'active',
};

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(RULES_PATH, 'utf8'), host: HOST, port: Number(PORT) },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `houses/${HOUSE_ID}`), seededHouse);
    await setDoc(doc(ctx.firestore(), `subscriptions/${SUB_ID}`), seededSubscription);
  });
});

const owner = () =>
  testEnv.authenticatedContext(OWNER_UID, { superAdmin: { [HOUSE_ID]: true } }).firestore();
const manager = () =>
  testEnv.authenticatedContext(ADMIN_UID, { admin: { [HOUSE_ID]: true } }).firestore();
const otherHouseManager = () =>
  testEnv.authenticatedContext(OTHER_ADMIN_UID, { admin: { [OTHER_HOUSE_ID]: true } }).firestore();

describe('subscriptions/{id}: no client writes (D6)', () => {
  it('BLOCKS a house owner creating a record for their own house', () =>
    assertFails(
      setDoc(doc(owner(), 'subscriptions/sub_forged'), {
        ...seededSubscription,
        stripeSubscriptionId: 'sub_forged',
      }),
    ));

  it('BLOCKS a house admin creating a decoy record that names a real Stripe subscription', () =>
    assertFails(
      setDoc(doc(manager(), 'subscriptions/decoy'), {
        stripeSubscriptionId: SUB_ID,
        userId: ADMIN_UID,
        houseId: HOUSE_ID,
        status: 'active',
      }),
    ));

  it('BLOCKS a house owner rewriting userId on their own record', () =>
    assertFails(updateDoc(doc(owner(), `subscriptions/${SUB_ID}`), { userId: ADMIN_UID })));

  it('BLOCKS an admin of another house re-parenting the record into their house', () =>
    assertFails(
      setDoc(doc(otherHouseManager(), `subscriptions/${SUB_ID}`), {
        ...seededSubscription,
        houseId: OTHER_HOUSE_ID,
      }),
    ));

  it('BLOCKS a house owner deleting the record', () =>
    assertFails(deleteDoc(doc(owner(), `subscriptions/${SUB_ID}`))));

  it("lets a house admin still read their house's record", () =>
    assertSucceeds(getDoc(doc(manager(), `subscriptions/${SUB_ID}`))));

  it('BLOCKS an admin of another house reading it', () =>
    assertFails(getDoc(doc(otherHouseManager(), `subscriptions/${SUB_ID}`))));
});

describe('houses/{id}.oxfordEnabled is server-owned (D5a)', () => {
  it('BLOCKS a house owner setting oxfordEnabled on a house without it', () =>
    assertFails(updateDoc(doc(owner(), `houses/${HOUSE_ID}`), { oxfordEnabled: true })));

  it('BLOCKS a house manager setting oxfordEnabled', () =>
    assertFails(updateDoc(doc(manager(), `houses/${HOUSE_ID}`), { oxfordEnabled: true })));

  it('BLOCKS a whole-house save that adds oxfordEnabled', () =>
    assertFails(
      updateDoc(doc(owner(), `houses/${HOUSE_ID}`), {
        ...seededHouse,
        name: 'Renamed',
        oxfordEnabled: true,
      }),
    ));

  it('BLOCKS a house owner clearing a server-set oxfordEnabled', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      updateDoc(doc(ctx.firestore(), `houses/${HOUSE_ID}`), { oxfordEnabled: true }),
    );
    await assertFails(
      updateDoc(doc(owner(), `houses/${HOUSE_ID}`), { oxfordEnabled: deleteField() }),
    );
  });
});

describe('houses/{id}.isDemoHouse is server-owned (D7)', () => {
  it('BLOCKS a house owner marking their house a demo house', () =>
    assertFails(updateDoc(doc(owner(), `houses/${HOUSE_ID}`), { isDemoHouse: true })));

  it('BLOCKS a house manager marking the house a demo house', () =>
    assertFails(updateDoc(doc(manager(), `houses/${HOUSE_ID}`), { isDemoHouse: true })));

  it('BLOCKS a house owner removing isDemoHouse', () =>
    assertFails(updateDoc(doc(owner(), `houses/${HOUSE_ID}`), { isDemoHouse: deleteField() })));
});

describe('house saves that leave the server-owned fields alone still pass', () => {
  it('a whole-house save echoing oxfordEnabled and isDemoHouse unchanged', async () => {
    await testEnv.withSecurityRulesDisabled((ctx) =>
      updateDoc(doc(ctx.firestore(), `houses/${HOUSE_ID}`), { oxfordEnabled: false }),
    );
    await assertSucceeds(
      updateDoc(doc(owner(), `houses/${HOUSE_ID}`), {
        ...seededHouse,
        oxfordEnabled: false,
        name: 'Renamed',
      }),
    );
  });

  it('a manager save that changes only the name', () =>
    assertSucceeds(updateDoc(doc(manager(), `houses/${HOUSE_ID}`), { name: 'Renamed' })));
});
