/**
 * Extensions to firebaseFakeHarness for the engagement, recurring
 * transactions, intergroup, branding, reflections and admin-removal
 * characterization specs.
 *
 * firebaseFakeHarness.ts was written as a byte-identical copy shared with
 * another branch, so it is extended here rather than edited. This module
 * adds what those slices need on top of it: document update() and delete(),
 * FieldValue.serverTimestamp(), FieldPath.documentId() (also as the modular
 * documentId()) and Timestamp.fromDate(). Calls keep landing in the
 * harness's one ordered call log.
 *
 * Specs import this module FIRST, before any slice: importing it imports the
 * harness, which registers the Firebase module mocks.
 */
// The harness must load first: it registers the mocks that the Firebase
// imports below resolve to.
import {firebaseCalls as harnessCalls} from './firebaseFakeHarness';
import {configureStore} from '@reduxjs/toolkit';
import type {Reducer} from '@reduxjs/toolkit';
import firestore from '@react-native-firebase/firestore';

export {
  autoIdPaths,
  docSnapshot,
  fakeTimestamp,
  now,
  querySnapshot,
  resetFirebaseFake,
  signInAs,
  signOut,
} from './firebaseFakeHarness';

const firestoreFn = firestore as any;
const fake = firestoreFn.__fake;

firestoreFn.FieldValue.serverTimestamp = () => ({
  fieldValue: 'serverTimestamp',
});
firestoreFn.FieldPath = {documentId: () => ({fieldPath: 'documentId'})};
// The modular documentId() the models call; the harness's package adapter
// has no FieldPath routing of its own.
firestoreFn.documentId = () => firestoreFn.FieldPath.documentId();
firestoreFn.Timestamp.fromDate = (date: Date) =>
  new fake.FakeTimestamp(date.toISOString());

// The harness hands out one shared db object; wrap its refs so documents
// also record update() and delete(), keeping track of each ref's path.
const db = firestoreFn();
const baseCollection = db.collection;

const wrapDoc = (ref: any, parentPath: string): any => {
  const path = `${parentPath}/${ref.id}`;
  return {
    ...ref,
    collection: (name: string) =>
      wrapCollection(ref.collection(name), `${path}/${name}`),
    update: (data: unknown) => fake.record('update', path, {data}, undefined),
    delete: () => fake.record('delete', path, {}, undefined),
  };
};

const wrapCollection = (ref: any, path: string): any => ({
  ...ref,
  doc: (id?: string) => wrapDoc(ref.doc(id), path),
  where: (...args: unknown[]) => wrapCollection(ref.where(...args), path),
  orderBy: (...args: unknown[]) => wrapCollection(ref.orderBy(...args), path),
  limit: (n: number) => wrapCollection(ref.limit(n), path),
});

db.collection = (name: string) => wrapCollection(baseCollection(name), name);

// ─── Fake controls ────────────────────────────────────────────────────────────

type Op = 'get' | 'set' | 'update' | 'delete' | 'callable';

export interface FirebaseCall {
  op: Op;
  path: string;
  constraints?: unknown[];
  data?: unknown;
  options?: unknown;
}

/** Every Firestore/Functions operation so far, in call order. */
export function firebaseCalls(): FirebaseCall[] {
  return harnessCalls() as FirebaseCall[];
}

/**
 * Makes every `op` on `path` resolve with `value` (until reset). A function
 * is called with each call record and its result (or promise) is used.
 */
export function respondTo(op: Op, path: string, value: any) {
  fake.responses.set(`${op} ${path}`, value);
}

/** Makes every `op` on `path` reject with `error` (until reset). */
export function failOn(op: Op, path: string, error: unknown) {
  fake.failures.set(`${op} ${path}`, error);
}

/** What FieldValue.serverTimestamp() returns in the fake. */
export const SERVER_TIMESTAMP = {fieldValue: 'serverTimestamp'};

/** What FieldPath.documentId() returns in the fake. */
export const DOCUMENT_ID = {fieldPath: 'documentId'};

/** A store holding just `reducers`; Timestamp lookalikes are allowed. */
export function buildStore<R extends Record<string, Reducer>>(reducers: R) {
  return configureStore({
    reducer: reducers,
    middleware: getDefault => getDefault({serializableCheck: false}),
  });
}

/** Freezes Date (not the microtask queue) at `iso`. */
export function freezeTime(iso: string) {
  jest.useFakeTimers({
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
  });
  jest.setSystemTime(new Date(iso));
}
