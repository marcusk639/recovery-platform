/**
 * Modular @react-native-firebase messaging and crashlytics functions on
 * namespaced-shaped package mocks (RN 0.88 upgrade, Task 7d). The same idea as
 * namespaced-packages.js, kept in its own file so the auth/firestore/functions
 * routing there is untouched.
 *
 * Each modular function takes the instance first and calls the method the
 * namespaced code called on it, with the same remaining arguments, so a suite
 * asserting on `messaging().onMessage` or `crashlytics().log` sees the same
 * calls after the code moves to `onMessage(getMessaging(), cb)` or
 * `log(getCrashlytics(), message)`. Statics are copied as they are: a mock
 * whose default export has no `AuthorizationStatus` gets no named one either,
 * so code reading it fails the same way on both APIs. Only own properties are
 * added; the namespaced default export keeps working.
 *
 *   jest.mock('@react-native-firebase/messaging', () =>
 *     require('<rel>/__mocks__/firebase-modular/namespaced-services').messagingPackage(() => mockMessaging));
 */
const onInstance =
  method =>
  (instance, ...args) =>
    instance[method](...args);

const MESSAGING_METHODS = [
  'getToken',
  'deleteToken',
  'requestPermission',
  'hasPermission',
  'onMessage',
  'onTokenRefresh',
  'onNotificationOpenedApp',
  'getInitialNotification',
  'setBackgroundMessageHandler',
  'subscribeToTopic',
  'unsubscribeFromTopic',
];

const CRASHLYTICS_METHODS = [
  'log',
  'recordError',
  'setUserId',
  'setAttribute',
  'setAttributes',
  'setCrashlyticsCollectionEnabled',
  'crash',
];

function withMethods(methods) {
  const modular = {};
  methods.forEach(name => {
    modular[name] = onInstance(name);
  });
  return modular;
}

function messagingPackage(messaging) {
  return Object.assign(messaging, withMethods(MESSAGING_METHODS), {
    getMessaging: () => messaging(),
    AuthorizationStatus: messaging.AuthorizationStatus,
  });
}

function crashlyticsPackage(crashlytics) {
  return Object.assign(crashlytics, withMethods(CRASHLYTICS_METHODS), {
    getCrashlytics: () => crashlytics(),
  });
}

// ref(getStorage(), path) calls storage().ref(path); putFile(ref, uri) and
// getDownloadURL(ref) call the same methods on the ref the namespaced code used.
function storagePackage(storage) {
  return Object.assign(storage, {
    getStorage: () => storage(),
    ref: (instance, ...args) => instance.ref(...args),
    putFile: (ref, ...args) => ref.putFile(...args),
    getDownloadURL: ref => ref.getDownloadURL(),
  });
}

function analyticsPackage(analytics) {
  return Object.assign(analytics, withMethods(['logEvent', 'logScreenView']), {
    getAnalytics: () => analytics(),
  });
}

module.exports = {
  messagingPackage,
  crashlyticsPackage,
  storagePackage,
  analyticsPackage,
};
