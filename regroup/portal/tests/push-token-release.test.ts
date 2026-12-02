// The portal bundles the phone's logout, which first releases the device's
// push token (M8, mobile services/pushTokenRelease.ts): it reads the token
// with getToken(getMessaging()), removes it from the user only when that is
// a string, and calls deleteToken. Messaging is inert here
// (tools/replacements.mjs: push belongs to the phone), and the release
// relies on the stand-in behaving as below, so the portal writes nothing and
// the sign-out goes ahead. The mobile side of that contract (no write for a
// non-string token) is pushTokenRelease.oplog.test.ts.
import { inert } from '../src/adapter/deferred';

type Messaging = {
  getMessaging: () => unknown;
  getToken: (m: unknown) => unknown;
  deleteToken: (m: unknown) => unknown;
};

test('inert messaging hands logout no token string and a deleteToken that settles', async () => {
  const messaging = inert('@react-native-firebase/messaging') as unknown as Messaging;
  const instance = messaging.getMessaging();

  const token = await messaging.getToken(instance);
  expect(typeof token).not.toBe('string');

  await expect(Promise.resolve(messaging.deleteToken(instance))).resolves.toBeDefined();
});
