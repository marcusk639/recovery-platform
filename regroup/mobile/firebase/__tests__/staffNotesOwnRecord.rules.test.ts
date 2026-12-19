/**
 * Firestore Security Rules Tests — a peer leader's own record in staff-only data (decision D24)
 *
 * A peer leader (rank 1) is a house admin and also a resident. Staff notes are
 * staff-only, so a peer leader may not read or delete resident notes about their
 * own guest record. A document filed on their own record may not be deleted by
 * them (they still read it, as every resident reads their own documents).
 * Managers and owners (rank >= 2) are unchanged. The app's list queries
 * (services/staffNotes.ts listResidentNotes, listShiftLogs) must stay provable.
 *
 *   cd firebase && firebase emulators:exec --only firestore --project demo-test \
 *     "cd .. && npx jest --config jest.config.rules.js staffNotesOwnRecord"
 */
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import * as fs from 'fs';
import * as path from 'path';

const H = 'houseA';
const [HOST, PORT] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
let testEnv: RulesTestEnvironment;

const seed = (docPath: string, data: Record<string, unknown>) =>
  testEnv.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), docPath), data));
const STAFF = { admin: { [H]: true }, guest: { [H]: true } };
const peerLeader = () => testEnv.authenticatedContext('pl', STAFF).firestore();
const manager = () => testEnv.authenticatedContext('mgr', STAFF).firestore();

const residentNote = (guestId: string) => ({
  houseId: H,
  type: 'resident_note',
  guestId,
  content: 'Note',
  authorId: 'mgr',
  authorName: 'Manager',
  createdAt: '2026-12-07T15:00:00.000Z',
  pinned: false,
});
const houseDocument = (extra: Record<string, unknown> = {}) => ({
  houseId: H,
  name: 'Lease.pdf',
  storagePath: `houses/${H}/documents/d`,
  uploadedBy: 'mgr',
  createdAt: '2026-12-07T15:00:00.000Z',
  ...extra,
});

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-staff-notes-own-record-rules',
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
  await seed(`house-roles/${H}_pl`, { tier: 'peerLeader' });
  await seed(`house-roles/${H}_mgr`, { tier: 'manager' });
  await seed('guests/plGuest', { houseId: H, userId: 'pl', status: 'active' });
  await seed('guests/mgrGuest', { houseId: H, userId: 'mgr', status: 'active' });
  await seed('guests/resGuest', { houseId: H, userId: 'res', status: 'active' });
  await seed('staffNotes/aboutPl', residentNote('plGuest'));
  await seed('staffNotes/aboutMgr', residentNote('mgrGuest'));
  await seed('staffNotes/aboutRes', residentNote('resGuest'));
  await seed('staffNotes/shift1', {
    houseId: H,
    type: 'shift_log',
    content: 'Quiet night',
    authorId: 'mgr',
    authorName: 'Manager',
    createdAt: '2026-12-07T15:00:00.000Z',
    pinned: false,
  });
});

const residentNotesQuery = (store: ReturnType<typeof peerLeader>, guestId: string) =>
  getDocs(
    query(
      collection(store, 'staffNotes'),
      where('houseId', '==', H),
      where('type', '==', 'resident_note'),
      where('guestId', '==', guestId),
    ),
  );

describe('staff notes about a peer leader’s own record', () => {
  it('BLOCKS the peer leader reading a note about themselves', () =>
    assertFails(getDoc(doc(peerLeader(), 'staffNotes/aboutPl'))));

  it('BLOCKS the peer leader deleting a note about themselves', () =>
    assertFails(deleteDoc(doc(peerLeader(), 'staffNotes/aboutPl'))));

  it('BLOCKS the peer leader listing the notes on their own record (listResidentNotes)', () =>
    assertFails(residentNotesQuery(peerLeader(), 'plGuest')));
});

describe("staff notes about another resident's record", () => {
  it('allows the peer leader reading one', () =>
    assertSucceeds(getDoc(doc(peerLeader(), 'staffNotes/aboutRes'))));

  it('allows the peer leader deleting one', () =>
    assertSucceeds(deleteDoc(doc(peerLeader(), 'staffNotes/aboutRes'))));

  it("allows the peer leader listing a resident's notes (listResidentNotes)", () =>
    assertSucceeds(residentNotesQuery(peerLeader(), 'resGuest')));

  it('allows the peer leader listing the shift log (listShiftLogs)', () =>
    assertSucceeds(
      getDocs(
        query(
          collection(peerLeader(), 'staffNotes'),
          where('houseId', '==', H),
          where('type', '==', 'shift_log'),
        ),
      ),
    ));
});

describe('managers are unchanged', () => {
  it('allows a manager reading and deleting a note about themselves', async () => {
    await assertSucceeds(getDoc(doc(manager(), 'staffNotes/aboutMgr')));
    await assertSucceeds(deleteDoc(doc(manager(), 'staffNotes/aboutMgr')));
  });

  it("allows a manager reading the peer leader's notes", () =>
    assertSucceeds(getDoc(doc(manager(), 'staffNotes/aboutPl'))));
});

describe('documents filed on a peer leader’s own record', () => {
  beforeEach(async () => {
    await seed('documents/plDoc', houseDocument({ guestId: 'plGuest' }));
    await seed('documents/resDoc', houseDocument({ guestId: 'resGuest' }));
    await seed('documents/mgrDoc', houseDocument({ guestId: 'mgrGuest' }));
    await seed('documents/houseDoc', houseDocument());
  });

  it('BLOCKS the peer leader deleting a document on their own record', () =>
    assertFails(deleteDoc(doc(peerLeader(), 'documents/plDoc'))));

  it('still lets the peer leader read their own document (as every resident does)', () =>
    assertSucceeds(getDoc(doc(peerLeader(), 'documents/plDoc'))));

  it("allows the peer leader deleting a resident's document", () =>
    assertSucceeds(deleteDoc(doc(peerLeader(), 'documents/resDoc'))));

  it('allows the peer leader deleting a house-wide document', () =>
    assertSucceeds(deleteDoc(doc(peerLeader(), 'documents/houseDoc'))));

  it('allows a manager deleting a document on their own record', () =>
    assertSucceeds(deleteDoc(doc(manager(), 'documents/mgrDoc'))));
});
