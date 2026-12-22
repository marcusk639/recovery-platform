/**
 * Shared harness for the sponsorshipSlice characterization specs.
 *
 * It replaces `@react-native-firebase/firestore` with a recording fake, so
 * each spec can pin exactly which paths a thunk reads and writes, with which
 * query constraints, in which order, and with which document shapes. Nothing
 * between the slice and the Firestore SDK is mocked: whatever data-access
 * layer the slice goes through runs for real.
 *
 * Test files import ONLY from this module, which guarantees the mocks are
 * registered before the slice under test is evaluated.
 */
import {configureStore} from '@reduxjs/toolkit';
import firestore from '@react-native-firebase/firestore';
import auth from '@react-native-firebase/auth';
import sponsorshipReducer, {requestSponsorship} from '../sponsorshipSlice';

jest.mock('../../../models/MemberModel', () => ({
  MemberModel: {getGroupMembers: jest.fn(() => Promise.resolve([]))},
}));

jest.mock('@react-native-firebase/auth', () => {
  const state: {currentUser: unknown} = {currentUser: null};
  const authFn: any = () => state;
  authFn.__state = state;
  // Modular getAuth() over the same state (RN 0.88 upgrade).
  return require('../../../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    authFn,
  );
});

jest.mock('@react-native-firebase/firestore', () => {
  const fake: any = {
    calls: [] as any[],
    responses: new Map<string, unknown>(),
    failures: new Map<string, unknown>(),
    autoIds: 0,
  };
  const respond = (op: string, path: string, fallback: unknown) => {
    const key = `${op} ${path}`;
    if (fake.failures.has(key)) {
      return Promise.reject(fake.failures.get(key));
    }
    if (fake.responses.has(key)) {
      return Promise.resolve(fake.responses.get(key));
    }
    return Promise.resolve(fallback);
  };
  const record = (op: string, path: string, extra: object, fallback: any) => {
    fake.calls.push({op, path, ...extra});
    return respond(op, path, fallback);
  };
  const docRef = (path: string, id: string): any => ({
    id,
    collection: (name: string) => collectionRef(`${path}/${name}`, []),
    get: () =>
      record('get', path, {}, {id, exists: () => false, data: () => undefined}),
    set: (data: unknown) => record('set', path, {data}, undefined),
    update: (data: unknown) => record('update', path, {data}, undefined),
  });
  const collectionRef = (path: string, constraints: unknown[]): any => ({
    doc: (id?: string) => {
      const docId = id ?? `auto-id-${++fake.autoIds}`;
      return docRef(`${path}/${docId}`, docId);
    },
    where: (field: string, op: string, value: unknown) =>
      collectionRef(path, [...constraints, ['where', field, op, value]]),
    orderBy: (field: string, dir: string) =>
      collectionRef(path, [...constraints, ['orderBy', field, dir]]),
    get: () => record('get', path, {constraints}, {empty: true, docs: []}),
    add: (data: unknown) => record('add', path, {data}, {id: 'added-id'}),
  });
  const db = {collection: (name: string) => collectionRef(name, [])};
  const firestoreFn: any = () => db;
  firestoreFn.FieldValue = {
    serverTimestamp: () => ({fieldValue: 'serverTimestamp'}),
  };
  firestoreFn.__fake = fake;
  // Modular doc/getDoc/addDoc/... route onto these namespaced-shaped refs,
  // so the recorded calls match the namespaced chain (RN 0.88 upgrade).
  return require('../../../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    firestoreFn,
  );
});

// ─── Fake controls ────────────────────────────────────────────────────────────

/** What the fake writes for `firestore.FieldValue.serverTimestamp()`. */
export const SERVER_TIMESTAMP = {fieldValue: 'serverTimestamp'};

export interface FirestoreCall {
  op: 'get' | 'set' | 'update' | 'add';
  path: string;
  constraints?: unknown[];
  data?: unknown;
}

const fake = (firestore as any).__fake;
const authState = (auth as any).__state;

/** Every Firestore operation issued so far, in call order. */
export function firestoreCalls(): FirestoreCall[] {
  return fake.calls;
}

/** Makes every `op` on `path` resolve with `value` (until reset). */
export function respondTo(op: FirestoreCall['op'], path: string, value: any) {
  fake.responses.set(`${op} ${path}`, value);
}

/** Makes every `op` on `path` reject with `error` (until reset). */
export function failOn(op: FirestoreCall['op'], path: string, error: unknown) {
  fake.failures.set(`${op} ${path}`, error);
}

/** A query snapshot over `docs`, shaped like the SDK's. */
export function querySnapshot(docs: Array<{id: string; data: object}>) {
  return {
    empty: docs.length === 0,
    docs: docs.map(d => ({id: d.id, data: () => d.data})),
  };
}

/** A document snapshot; `data` undefined means the document is missing. */
export function docSnapshot(id: string, data: object | undefined) {
  return {id, exists: () => data !== undefined, data: () => data};
}

/** A Firestore-Timestamp lookalike: it has toDate() but no Date methods. */
export function fakeTimestamp(iso: string) {
  return {toDate: () => new Date(iso)};
}

export function signInAs(user: {uid: string; displayName: string | null}) {
  authState.currentUser = user;
}

export function signOut() {
  authState.currentUser = null;
}

export function resetSponsorshipHarness() {
  fake.calls.length = 0;
  fake.responses.clear();
  fake.failures.clear();
  fake.autoIds = 0;
  signInAs({uid: 'user-1', displayName: 'Test User'});
}

export function buildStore() {
  return configureStore({
    reducer: {sponsorship: sponsorshipReducer},
    // Some payloads carry Firestore sentinels/Timestamps; the specs pin
    // them as they are, so the dev-only serializability warning is noise.
    middleware: getDefault => getDefault({serializableCheck: false}),
  });
}

export type TestStore = ReturnType<typeof buildStore>;

// ─── Sponsorship-request fixtures ─────────────────────────────────────────────

export const REQUESTS = 'groups/group-1/sponsorshipRequests';
export const REQUEST_ARG = {
  groupId: 'group-1',
  sponsorId: 'sponsor-1',
  message: 'Please',
};
export const storedRequest = {
  sponsorId: 'sponsor-1',
  sponseeId: 'user-1',
  sponseeName: 'Test User',
  message: 'Please',
  status: 'pending',
  createdAt: fakeTimestamp('2026-01-01T00:00:00Z'),
};

/** A store whose state already holds pending request `req-1`. */
export async function storeWithRequest(): Promise<TestStore> {
  respondTo(
    'get',
    `${REQUESTS}/auto-id-1`,
    docSnapshot('req-1', storedRequest),
  );
  const store = buildStore();
  await store.dispatch(requestSponsorship(REQUEST_ARG));
  firestoreCalls().length = 0;
  return store;
}

export {
  fetchGroupSponsorships,
  fetchSponsorshipAnalytics,
  createNewSponsorship,
  updateSponsorshipStatus,
  fetchSponsorChatMessages,
  sendSponsorChatMessage,
  fetchGroupSponsors,
  requestSponsorship,
  acceptSponsorshipRequest,
  rejectSponsorshipRequest,
  updateSponsorAvailability,
} from '../sponsorshipSlice';
