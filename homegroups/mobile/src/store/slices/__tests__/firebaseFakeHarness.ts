/**
 * Shared harness for the groupResources, stepWork and literature slice
 * characterization specs. Generalized from the sponsorship harness.
 *
 * It replaces the Firestore, Storage, Functions and Auth modules with
 * recording fakes, so each spec can pin which paths a thunk reads and
 * writes, with which query constraints and write options, in which order
 * (across all three services), and with which document shapes. Nothing
 * between the slices and the Firebase SDKs is mocked: whatever data-access
 * layer the slices go through runs for real.
 *
 * Test files import ONLY from this module, which guarantees the mocks are
 * registered before the slices under test are evaluated.
 *
 * The fakes keep their namespaced shape; each package mock is wrapped with
 * the modular-API adapters in __mocks__/firebase-modular (RN 0.88 upgrade),
 * so `getDoc(doc(collection(getFirestore(), 'c'), id))` reaches the same
 * recording refs, and records the same calls, as the namespaced chain did.
 */
import {configureStore} from '@reduxjs/toolkit';
import firestore from '@react-native-firebase/firestore';
import auth from '@react-native-firebase/auth';
import groupResourcesReducer from '../groupResourcesSlice';
import stepWorkReducer from '../stepWorkSlice';
import literatureReducer from '../literatureSlice';

jest.mock('@react-native-firebase/auth', () => {
  const state: {currentUser: unknown} = {currentUser: null};
  const authFn: any = () => state;
  authFn.__state = state;
  return require('../../../../__mocks__/firebase-modular/namespaced-packages').authPackage(
    authFn,
  );
});

jest.mock('@react-native-firebase/firestore', () => {
  class FakeTimestamp {
    iso: string;
    constructor(value: string) {
      this.iso = value;
    }
    toDate() {
      return new Date(this.iso);
    }
  }
  const fake: any = {
    calls: [] as any[],
    responses: new Map<string, unknown>(),
    failures: new Map<string, unknown>(),
    autoIdPaths: [] as string[],
    progress: [] as unknown[],
    now: new FakeTimestamp('2026-03-10T12:00:00Z'),
    FakeTimestamp,
  };
  const respond = (call: any, fallback: unknown) => {
    const key = `${call.op} ${call.path}`;
    if (fake.failures.has(key)) {
      return Promise.reject(fake.failures.get(key));
    }
    if (fake.responses.has(key)) {
      const value = fake.responses.get(key);
      // A function answers per call (e.g. per query constraints).
      return Promise.resolve(typeof value === 'function' ? value(call) : value);
    }
    return Promise.resolve(fallback);
  };
  const record = (op: string, path: string, extra: object, fallback: any) => {
    const call = {op, path, ...extra};
    fake.calls.push(call);
    return respond(call, fallback);
  };
  fake.record = record;
  const docRef = (path: string, id: string): any => ({
    id,
    collection: (name: string) => collectionRef(`${path}/${name}`, []),
    get: () =>
      record('get', path, {}, {id, exists: () => false, data: () => undefined}),
    set: (data: unknown, options?: unknown) =>
      record('set', path, options ? {data, options} : {data}, undefined),
  });
  const collectionRef = (path: string, constraints: unknown[]): any => {
    const narrow = (c: unknown[]) => collectionRef(path, [...constraints, c]);
    return {
      doc: (id?: string) => {
        if (id !== undefined) {
          return docRef(`${path}/${id}`, id);
        }
        const autoId = `auto-id-${fake.autoIdPaths.length + 1}`;
        fake.autoIdPaths.push(`${path}/${autoId}`);
        return docRef(`${path}/${autoId}`, autoId);
      },
      where: (field: string, op: string, value: unknown) =>
        narrow(['where', field, op, value]),
      orderBy: (field: string, dir: string) => narrow(['orderBy', field, dir]),
      limit: (n: number) => narrow(['limit', n]),
      get: () => record('get', path, {constraints}, {empty: true, docs: []}),
    };
  };
  const db = {collection: (name: string) => collectionRef(name, [])};
  const firestoreFn: any = () => db;
  firestoreFn.Timestamp = {now: () => fake.now};
  firestoreFn.FieldValue = {
    arrayUnion: (...elements: unknown[]) => ({
      fieldValue: 'arrayUnion',
      elements,
    }),
  };
  firestoreFn.__fake = fake;
  return require('../../../../__mocks__/firebase-modular/namespaced-packages').firestorePackage(
    firestoreFn,
  );
});

jest.mock('@react-native-firebase/storage', () => {
  const {__fake: fake} = jest.requireMock('@react-native-firebase/firestore');
  const ref = (path: string) => ({
    putFile: (fileUri: string) => {
      const task: any = fake.record('putFile', path, {fileUri}, undefined);
      task.on = (event: string, listener: (s: unknown) => void) => {
        fake.calls.push({op: 'on', path, event});
        fake.progress.forEach(listener);
      };
      return task;
    },
    getDownloadURL: () =>
      fake.record('getDownloadURL', path, {}, `https://files/${path}`),
  });
  return require('../../../../__mocks__/firebase-modular/namespaced-services').storagePackage(
    () => ({ref}),
  );
});

jest.mock('@react-native-firebase/functions', () => {
  const {__fake: fake} = jest.requireMock('@react-native-firebase/firestore');
  const httpsCallable = (name: string) => (data: unknown) =>
    fake.record('callable', name, {data}, {data: {}});
  return require('../../../../__mocks__/firebase-modular/namespaced-packages').functionsPackage(
    () => ({httpsCallable}),
  );
});

// ─── Fake controls ────────────────────────────────────────────────────────────

export interface FirebaseCall {
  op: 'get' | 'set' | 'putFile' | 'on' | 'getDownloadURL' | 'callable';
  path: string;
  constraints?: unknown[];
  data?: unknown;
  options?: unknown;
  fileUri?: string;
  event?: string;
}

type ResponseOp = Exclude<FirebaseCall['op'], 'on'>;

const fake = (firestore as any).__fake;
const authState = (auth as any).__state;

/** Every Firestore/Storage/Functions operation so far, in call order. */
export function firebaseCalls(): FirebaseCall[] {
  return fake.calls;
}

/** Paths of the auto-generated document ids handed out so far, in order. */
export function autoIdPaths(): string[] {
  return fake.autoIdPaths;
}

/**
 * Makes every `op` on `path` resolve with `value` (until reset). A function
 * is called with each call record and its result (or promise) is used.
 */
export function respondTo(op: ResponseOp, path: string, value: any) {
  fake.responses.set(`${op} ${path}`, value);
}

/** Makes every `op` on `path` reject with `error` (until reset). */
export function failOn(op: ResponseOp, path: string, error: unknown) {
  fake.failures.set(`${op} ${path}`, error);
}

/** Snapshots every upload task's state_changed listener receives. */
export function emitUploadProgress(
  snapshots: Array<{bytesTransferred: number; totalBytes: number}>,
) {
  fake.progress = snapshots;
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
  return new fake.FakeTimestamp(iso);
}

/** What `firestore.Timestamp.now()` returns: 2026-03-10T12:00:00Z. */
export function now() {
  return fake.now;
}

export function signInAs(user: {
  uid: string;
  email?: string | null;
  displayName?: string | null;
}) {
  authState.currentUser = user;
}

export function signOut() {
  authState.currentUser = null;
}

export function resetFirebaseFake() {
  fake.calls.length = 0;
  fake.responses.clear();
  fake.failures.clear();
  fake.autoIdPaths.length = 0;
  fake.progress = [];
  signInAs({uid: 'user-1', email: 'user1@example.com', displayName: null});
}

export function buildStore() {
  return configureStore({
    reducer: {
      groupResources: groupResourcesReducer,
      stepWork: stepWorkReducer,
      literature: literatureReducer,
    },
    // Payloads carry Timestamp lookalikes; the specs pin them as they are,
    // so the dev-only serializability warning is noise.
    middleware: getDefault => getDefault({serializableCheck: false}),
  });
}

export type TestStore = ReturnType<typeof buildStore>;

export {
  loadGroupResources,
  uploadGroupResource,
  addGroupResourceLink,
  deleteGroupResource,
} from '../groupResourcesSlice';
export {
  loadStepProgress,
  updateCurrentStep,
  completeStep,
  saveStepNote,
  loadStepNotes,
} from '../stepWorkSlice';
export {
  loadLiteratureIndex,
  loadSavedLiterature,
  loadGroupBookmarks,
  saveLiterature,
  bookmarkForGroup,
} from '../literatureSlice';
