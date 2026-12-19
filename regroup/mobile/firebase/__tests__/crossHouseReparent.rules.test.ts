/**
 * Firestore Security Rules Tests — records that must not move between houses
 *
 * guest-archive/{guestId}: an update needs the admin to hold both the record's
 * current house and the house the write leaves it in. Checking only the new
 * houseId let an admin of any house pull another house's archived discharge
 * and financial record into their own, then read or rewrite it.
 *
 * ees-records/{id}: houseId is immutable. onGuestWrite recomputes a house's
 * unpaid equal expense shares from the first unpaid record of that house and
 * week, so a record moved in from another house would set what its residents
 * owe.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "npm --prefix .. run test:rules -- crossHouseReparent"
 */

import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const PROJECT_ID = 'rats-cross-house-reparent-rules-test';
const RULES_PATH = path.resolve(__dirname, '../firestore.rules');
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');

const HOUSE_A = 'houseA';
const HOUSE_B = 'houseB';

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
    const db = ctx.firestore();
    // OD-5: these admins hold only the admin claim (rank 1, a peer leader), whose
    // archive writes need the house setting; on here, so the tests isolate the
    // house boundary.
    await setDoc(doc(db, `houses/${HOUSE_A}`), { id: HOUSE_A, peerLeadersCanDischarge: true });
    await setDoc(doc(db, `houses/${HOUSE_B}`), { id: HOUSE_B, peerLeadersCanDischarge: true });
    await setDoc(doc(db, 'guest-archive/guestOfB'), {
      id: 'guestOfB',
      houseId: HOUSE_B,
      userId: 'residentB',
      rentOwed: 12000,
    });
    await setDoc(doc(db, 'ees-records/recordOfA'), {
      id: 'recordOfA',
      houseId: HOUSE_A,
      guestId: 'guestOfA',
      weekStart: '2026-12-07',
      amount: 50,
      paid: false,
    });
  });
});

const adminOf = (...houses: string[]) =>
  testEnv
    .authenticatedContext(`admin-${houses.join('-')}`, {
      admin: Object.fromEntries(houses.map((h) => [h, true])),
    })
    .firestore();

describe('guest-archive: an archived record stays in its house', () => {
  it("an admin of another house cannot move a house's archived record into their own", () =>
    assertFails(updateDoc(doc(adminOf(HOUSE_A), 'guest-archive/guestOfB'), { houseId: HOUSE_A })));

  it("an admin of another house cannot overwrite a house's archived record with a set", () =>
    assertFails(
      setDoc(doc(adminOf(HOUSE_A), 'guest-archive/guestOfB'), {
        id: 'guestOfB',
        houseId: HOUSE_A,
        userId: 'residentB',
        rentOwed: 0,
      }),
    ));

  it("the record's own house admin re-archives it (discharge set over an existing record)", () =>
    assertSucceeds(
      setDoc(doc(adminOf(HOUSE_B), 'guest-archive/guestOfB'), {
        id: 'guestOfB',
        houseId: HOUSE_B,
        userId: 'residentB',
        rentOwed: 0,
      }),
    ));

  it("the record's own house admin cannot push it into a house they don't admin", () =>
    assertFails(updateDoc(doc(adminOf(HOUSE_B), 'guest-archive/guestOfB'), { houseId: HOUSE_A })));

  it('an admin of both houses may move it', () =>
    assertSucceeds(
      updateDoc(doc(adminOf(HOUSE_A, HOUSE_B), 'guest-archive/guestOfB'), { houseId: HOUSE_A }),
    ));

  it('a new archive record is created in the admin’s own house', () =>
    assertSucceeds(
      setDoc(doc(adminOf(HOUSE_A), 'guest-archive/newGuestOfA'), {
        id: 'newGuestOfA',
        houseId: HOUSE_A,
      }),
    ));
});

describe('ees-records: a record stays in its house', () => {
  it("an admin cannot move their house's record into another house", () =>
    assertFails(updateDoc(doc(adminOf(HOUSE_A), 'ees-records/recordOfA'), { houseId: HOUSE_B })));

  it('an admin marks their own house record paid (services/oxford/ees.ts)', () =>
    assertSucceeds(
      updateDoc(doc(adminOf(HOUSE_A), 'ees-records/recordOfA'), {
        paid: true,
        paidAt: '2026-12-07T00:00:00.000Z',
      }),
    ));

  it('an admin of another house cannot update the record', () =>
    assertFails(updateDoc(doc(adminOf(HOUSE_B), 'ees-records/recordOfA'), { paid: true })));
});
