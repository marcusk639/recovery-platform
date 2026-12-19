/**
 * Firestore Security Rules Tests — drug-tests create (decision D21)
 *
 * A drug test is immutable and feeds the court export by guestId
 * (functions callable/compliance.ts). An admin of house A who knew a house B
 * resident's guest id could file a positive test that printed in B's export.
 * Create now needs: the guest doc to belong to the house the record names, the
 * caller to be the observer, and only the fields the app writes
 * (services/drugTests.ts logDrugTest, from screens/DrugTesting/DrugTestForm.tsx).
 * Who may file is unchanged: any admin of the house.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js drugTestCreate"
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const HOUSE_A = 'houseA';
const HOUSE_B = 'houseB';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
let testEnv: RulesTestEnvironment;

const seed = (docPath: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), docPath), data));
const adminOf = (uid: string, ...houses: string[]) =>
  testEnv
    .authenticatedContext(uid, { admin: Object.fromEntries(houses.map((h) => [h, true])) })
    .firestore();

/** The record logDrugTest writes for DrugTestForm's payload. */
const mobileTest = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  guestId: 'guestA',
  houseId: HOUSE_A,
  testDate: '2026-12-07T15:00:00.000Z',
  result: 'positive',
  testType: 'urine',
  substancesDetected: ['THC'],
  observedBy: 'staffA',
  observerName: 'Sam Staff',
  notes: '',
  isRandom: false,
  escalationTriggered: true,
  createdAt: '2026-12-07T15:00:01.000Z',
  ...overrides,
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-drug-test-create-rules',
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
  await seed('guests/guestA', { houseId: HOUSE_A, userId: 'resA', status: 'active' });
  await seed('guests/guestB', { houseId: HOUSE_B, userId: 'resB', status: 'active' });
});

describe('the app-shaped create', () => {
  it('allows a house admin logging a positive test for a resident of their house', () =>
    assertSucceeds(setDoc(doc(adminOf('staffA', HOUSE_A), 'drug-tests/t1'), mobileTest('t1'))));

  it('allows a negative test with no substances', () =>
    assertSucceeds(
      setDoc(
        doc(adminOf('staffA', HOUSE_A), 'drug-tests/t2'),
        mobileTest('t2', {
          result: 'negative',
          substancesDetected: [],
          escalationTriggered: false,
        }),
      ),
    ));

  it('allows the optional scheduledDate of a random-schedule test', () =>
    assertSucceeds(
      setDoc(
        doc(adminOf('staffA', HOUSE_A), 'drug-tests/t3'),
        mobileTest('t3', { isRandom: true, scheduledDate: '2026-12-07' }),
      ),
    ));
});

describe('a record about another house’s resident (the D21 finding)', () => {
  it("BLOCKS an admin of house A filing for house B's resident under house A", () =>
    assertFails(
      setDoc(
        doc(adminOf('staffA', HOUSE_A), 'drug-tests/x1'),
        mobileTest('x1', { guestId: 'guestB' }),
      ),
    ));

  it('BLOCKS a guestId with no guest doc', () =>
    assertFails(
      setDoc(
        doc(adminOf('staffA', HOUSE_A), 'drug-tests/x2'),
        mobileTest('x2', { guestId: 'noSuchGuest' }),
      ),
    ));

  it("BLOCKS an admin of both houses naming house B with house A's resident", () =>
    assertFails(
      setDoc(
        doc(adminOf('staffA', HOUSE_A, HOUSE_B), 'drug-tests/x3'),
        mobileTest('x3', { houseId: HOUSE_B }),
      ),
    ));
});

describe('the observer is the caller', () => {
  it('BLOCKS a record observed by someone else', () =>
    assertFails(
      setDoc(
        doc(adminOf('staffA', HOUSE_A), 'drug-tests/o1'),
        mobileTest('o1', { observedBy: 'anotherStaff' }),
      ),
    ));

  it('BLOCKS a record with no observer', async () => {
    const { observedBy: _omitted, ...noObserver } = mobileTest('o2');
    await assertFails(setDoc(doc(adminOf('staffA', HOUSE_A), 'drug-tests/o2'), noObserver));
  });
});

describe('only the fields the app writes', () => {
  it('BLOCKS an extra field', () =>
    assertFails(
      setDoc(
        doc(adminOf('staffA', HOUSE_A), 'drug-tests/f1'),
        mobileTest('f1', { courtNote: 'violated terms' }),
      ),
    ));
});

describe('a peer leader filing on their own guest record (owner decision OD-8)', () => {
  // A peer leader is a house admin who is also a resident there.
  const peerLeader = () => adminOf('pl', HOUSE_A);
  beforeEach(async () => {
    await seed(`house-roles/${HOUSE_A}_pl`, { tier: 'peerLeader' });
    await seed(`house-roles/${HOUSE_A}_mgr`, { tier: 'manager' });
    await seed('guests/plGuest', { houseId: HOUSE_A, userId: 'pl', status: 'active' });
    await seed('guests/mgrGuest', { houseId: HOUSE_A, userId: 'mgr', status: 'active' });
  });

  it('BLOCKS a peer leader filing on their own record', () =>
    assertFails(
      setDoc(
        doc(peerLeader(), 'drug-tests/p1'),
        mobileTest('p1', { guestId: 'plGuest', observedBy: 'pl' }),
      ),
    ));

  it("allows a peer leader filing on another resident's record", () =>
    assertSucceeds(
      setDoc(doc(peerLeader(), 'drug-tests/p2'), mobileTest('p2', { observedBy: 'pl' })),
    ));

  it('allows a peer leader filing on a record with no account yet', async () => {
    await seed('guests/intake', { houseId: HOUSE_A, userId: '', status: 'active' });
    await assertSucceeds(
      setDoc(
        doc(peerLeader(), 'drug-tests/p3'),
        mobileTest('p3', { guestId: 'intake', observedBy: 'pl' }),
      ),
    );
  });

  it('leaves a manager (rank 2) unaffected, own record included', () =>
    assertSucceeds(
      setDoc(
        doc(adminOf('mgr', HOUSE_A), 'drug-tests/p4'),
        mobileTest('p4', { guestId: 'mgrGuest', observedBy: 'mgr' }),
      ),
    ));
});

describe('unchanged', () => {
  it('BLOCKS a resident filing a test', () =>
    assertFails(
      setDoc(
        doc(
          testEnv.authenticatedContext('resA', { guest: { [HOUSE_A]: true } }).firestore(),
          'drug-tests/r1',
        ),
        mobileTest('r1', { observedBy: 'resA' }),
      ),
    ));

  it('BLOCKS an update or delete of a filed test', async () => {
    await seed('drug-tests/u1', mobileTest('u1'));
    await assertFails(
      updateDoc(doc(adminOf('staffA', HOUSE_A), 'drug-tests/u1'), { result: 'negative' }),
    );
    await assertFails(deleteDoc(doc(adminOf('staffA', HOUSE_A), 'drug-tests/u1')));
  });
});
