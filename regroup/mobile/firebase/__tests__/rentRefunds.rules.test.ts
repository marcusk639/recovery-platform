/**
 * rentRefunds/{paymentId}_{requestId}: the audit record of each rent refund
 * made from the app (functions refunds/refundRecord.ts). Server-only: the
 * record is also what makes a repeated refund request a no-op, so a client
 * that could write or delete one could make the callable refund again, and
 * the record names the staff member who refunded. Every client is refused,
 * the house's owner and the refunding manager included.
 *
 * Requires the Firestore emulator (FIRESTORE_EMULATOR_HOST, set by
 * `firebase emulators:exec`).
 */
import {
  initializeTestEnvironment,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
const RECORD = 'rentRefunds/pi_1_req-00001';
const FIELDS = {
  paymentId: 'pi_1',
  requestId: 'req-00001',
  houseId: 'house-1',
  amountCents: 50000,
  initiatedByUid: 'manager-1',
  status: 'refunded',
  refundId: 're_1',
};

let testEnv: RulesTestEnvironment;

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'rats-rent-refunds-rules-test',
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
    await setDoc(doc(ctx.firestore(), RECORD), FIELDS);
  });
});

const owner = () =>
  testEnv
    .authenticatedContext('owner-1', { superAdmin: ['house-1'], admin: ['house-1'] })
    .firestore();
const manager = () => testEnv.authenticatedContext('manager-1', { admin: ['house-1'] }).firestore();

describe('rentRefunds: server-only', () => {
  it("the house's owner cannot read or list refund records", async () => {
    await assertFails(getDoc(doc(owner(), RECORD)));
    await assertFails(getDocs(collection(owner(), 'rentRefunds')));
  });

  it('the manager who refunded cannot read, change or delete the record', async () => {
    await assertFails(getDoc(doc(manager(), RECORD)));
    await assertFails(updateDoc(doc(manager(), RECORD), { status: 'pending' }));
    await assertFails(deleteDoc(doc(manager(), RECORD)));
  });

  it('nobody can create a record, which would stand in for a refund never made', async () => {
    await assertFails(setDoc(doc(owner(), 'rentRefunds/pi_1_req-00002'), FIELDS));
    await assertFails(setDoc(doc(manager(), 'rentRefunds/pi_1_req-00003'), FIELDS));
  });

  it('a resident and a signed-out caller cannot read or write one', async () => {
    const resident = testEnv.authenticatedContext('resident-1', { guest: ['house-1'] }).firestore();
    await assertFails(getDoc(doc(resident, RECORD)));
    const anon = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anon, RECORD)));
    await assertFails(setDoc(doc(anon, 'rentRefunds/pi_1_req-00004'), FIELDS));
  });
});
