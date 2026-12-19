/**
 * Firestore Security Rules Tests — complaints confidentiality (owner decision OD-7, option A)
 *
 * Residents file complaints in /complaints, which only the house's admins and
 * the plaintiff (for their own) read. They may no longer write the house doc's
 * complaints map, which every resident of the house reads. On /complaints a
 * non-admin update keeps plaintiff, guestId and houseId: reads follow the
 * plaintiff, so changing it would let a resident read, or un-anonymize, someone
 * else's complaint.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js complaintsConfidentiality"
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { deleteField, doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const H = 'houseA';
const OTHER = 'houseB';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
let testEnv: RulesTestEnvironment;

const seed = (docPath: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), docPath), data));
const resident = (uid: string, house = H) =>
  testEnv.authenticatedContext(uid, { guest: { [house]: true } }).firestore();
const staff = () => testEnv.authenticatedContext('staff', { admin: { [H]: true } }).firestore();

/** The complaint a resident files (plaintiff is their auth uid, in their own house). */
const complaint = (id: string, plaintiff: string, extra: Record<string, unknown> = {}) => ({
  id,
  plaintiff,
  plaintiffType: 'guest',
  description: 'Noise after curfew',
  reply: '',
  houseId: H,
  createdAt: '2026-12-07T15:00:00.000Z',
  updatedAt: '2026-12-07T15:00:00.000Z',
  ...extra,
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-complaints-confidentiality-rules',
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
  await seed(`houses/${H}`, { id: H, name: 'House A', complaints: {}, issues: {} });
  await seed('complaints/c1', complaint('c1', 'alice'));
  await seed('complaints/anon', complaint('anon', '', { plaintiffType: 'anonymous' }));
});

describe('filing a complaint', () => {
  it('allows the resident-shaped create (plaintiff is the caller, own house)', () =>
    assertSucceeds(setDoc(doc(resident('bob'), 'complaints/new1'), complaint('new1', 'bob'))));

  it('BLOCKS a resident filing in someone else’s name', () =>
    assertFails(setDoc(doc(resident('bob'), 'complaints/new2'), complaint('new2', 'alice'))));

  it('BLOCKS a resident filing in another house', () =>
    assertFails(
      setDoc(doc(resident('bob'), 'complaints/new3'), complaint('new3', 'bob', { houseId: OTHER })),
    ));

  it('allows a house admin filing for anyone, anonymous included', () =>
    assertSucceeds(
      setDoc(
        doc(staff(), 'complaints/new4'),
        complaint('new4', '', { plaintiffType: 'anonymous' }),
      ),
    ));
});

describe('reading a complaint', () => {
  it('allows the plaintiff to read their own', () =>
    assertSucceeds(getDoc(doc(resident('alice'), 'complaints/c1'))));

  it('allows a house admin to read it', () =>
    assertSucceeds(getDoc(doc(staff(), 'complaints/c1'))));

  it('BLOCKS another resident of the house', () =>
    assertFails(getDoc(doc(resident('bob'), 'complaints/c1'))));

  it('BLOCKS every resident from an anonymous complaint', () =>
    assertFails(getDoc(doc(resident('alice'), 'complaints/anon'))));
});

describe('a non-admin update keeps plaintiff, guestId and houseId (OD-7)', () => {
  it("BLOCKS a resident redirecting another resident's complaint to themselves", () =>
    assertFails(updateDoc(doc(resident('bob'), 'complaints/c1'), { plaintiff: 'bob' })));

  it('BLOCKS a resident claiming an anonymous complaint', () =>
    assertFails(updateDoc(doc(resident('bob'), 'complaints/anon'), { plaintiff: 'bob' })));

  it('BLOCKS a resident clearing the plaintiff', () =>
    assertFails(updateDoc(doc(resident('bob'), 'complaints/c1'), { plaintiff: deleteField() })));

  it('BLOCKS a resident setting or changing guestId', () =>
    assertFails(updateDoc(doc(resident('bob'), 'complaints/c1'), { guestId: 'bobGuest' })));

  it('BLOCKS a resident moving it to another house', () =>
    assertFails(updateDoc(doc(resident('bob'), 'complaints/c1'), { houseId: OTHER })));

  it('allows the plaintiff editing their own description', () =>
    assertSucceeds(
      updateDoc(doc(resident('alice'), 'complaints/c1'), { description: 'Noise after 11pm' }),
    ));

  it('allows a house admin replying', () =>
    assertSucceeds(updateDoc(doc(staff(), 'complaints/c1'), { reply: 'Spoken to' })));
});

describe('the house document complaints map (OD-7)', () => {
  it('BLOCKS a resident writing the house complaints map', () =>
    assertFails(
      updateDoc(doc(resident('bob'), `houses/${H}`), {
        complaints: { x1: complaint('x1', 'bob') },
      }),
    ));

  it('still allows a resident writing issues', () =>
    assertSucceeds(
      updateDoc(doc(resident('bob'), `houses/${H}`), { issues: { i1: { description: 'Leak' } } }),
    ));

  it('still allows a house admin writing the complaints map (replies, removal)', () =>
    assertSucceeds(updateDoc(doc(staff(), `houses/${H}`), { complaints: {} })));
});
