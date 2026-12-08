/**
 * Modular @react-native-firebase functions on namespaced-shaped package mocks
 * (RN 0.88 upgrade, Task 7).
 *
 * jest.setup.js's global mocks, and suites that hand-roll a namespaced package
 * mock (`() => ({collection: ...})`), wrap that default export with these, so
 * code on the modular API reaches the same jest.fns the suite already set up
 * and asserts on: getFirestore() returns firestore(), getDoc(doc(col, id))
 * calls col.doc(id).get() (see namespaced-adapter.js), serverTimestamp() calls
 * firestore.FieldValue.serverTimestamp(), httpsCallable(getFunctions(), name)
 * calls functions().httpsCallable(name). Only own properties are added; the
 * namespaced default export keeps working for groups not yet migrated.
 *
 *   jest.mock('@react-native-firebase/auth', () =>
 *     require('<rel>/__mocks__/firebase-modular/namespaced-packages').authPackage(() => mockAuth));
 */
const adapter = require('./namespaced-adapter');

function firestorePackage(firestore) {
  const fieldValue =
    name =>
    (...args) =>
      firestore.FieldValue[name](...args);
  return Object.assign(firestore, adapter, {
    getFirestore: () => firestore(),
    // RNFB 25.1.0 lib/modular.ts:343: applies the settings to the app's default
    // instance, then resolves with it.
    initializeFirestore: (_app, settings) =>
      Promise.resolve(firestore().settings(settings)).then(() => firestore()),
    serverTimestamp: fieldValue('serverTimestamp'),
    increment: fieldValue('increment'),
    arrayUnion: fieldValue('arrayUnion'),
    arrayRemove: fieldValue('arrayRemove'),
    deleteField: fieldValue('delete'),
  });
}

function authPackage(auth) {
  return Object.assign(auth, {getAuth: () => auth()});
}

function functionsPackage(functions) {
  return Object.assign(functions, {
    getFunctions: () => functions(),
    httpsCallable: (instance, ...args) => instance.httpsCallable(...args),
  });
}

module.exports = {firestorePackage, authPackage, functionsPackage};
