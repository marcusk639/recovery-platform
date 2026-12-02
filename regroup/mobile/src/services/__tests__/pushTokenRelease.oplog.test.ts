/**
 * releaseDevicePushToken (services/pushTokenRelease.ts), run by the logout
 * thunk before it signs out, against the Firebase operation log.
 *
 * The server pushes to every token in users/{id}.messagingToken. Logging out
 * used to leave this device's token there, so on a shared phone the next
 * person to sign in got the previous user's pushes, money pushes that name
 * residents included (M8). Logout now removes this device's token from the
 * signed-in user's doc and deletes the token at FCM. Both are best effort:
 * nothing here may stop the sign-out, and nothing logged names the token.
 */
jest.mock('../../../firebase-setup', () => require('../../../__mocks__/firebase-modular/setup'));
jest.mock('@react-native-firebase/firestore', () =>
  require('../../../__mocks__/firebase-modular/firestore'),
);
jest.mock('@react-native-firebase/functions', () =>
  require('../../../__mocks__/firebase-modular/functions'),
);
jest.mock('@react-native-firebase/auth', () => require('../../../__mocks__/firebase-modular/auth'));
jest.mock('@react-native-firebase/storage', () =>
  require('../../../__mocks__/firebase-modular/storage'),
);
jest.mock('@react-native-firebase/messaging', () =>
  require('../../../__mocks__/firebase-modular/messaging'),
);
jest.mock('../../../google/timezone', () => ({ getTimezone: jest.fn(async () => 'UTC') }));
jest.mock('../../util/logging', () => ({ logException: jest.fn() }));

import { failNext, getOpLog, readDoc, resetOpLog, seedDoc } from '../../../__mocks__/firebase-modular/log';
import { logException } from '../../util/logging';
import { releaseDevicePushToken, PUSH_TOKEN_STEP_TIMEOUT_MS } from '../pushTokenRelease';

const auth = require('../../../__mocks__/firebase-modular/auth');
const messaging = require('../../../__mocks__/firebase-modular/messaging').instance;
const firestore = require('../../../__mocks__/firebase-modular/firestore');

const TOKEN = 'tok-this-device';
const logged = logException as jest.Mock;

beforeEach(() => {
  resetOpLog();
  logged.mockClear();
  auth.setCurrentUser({ uid: 'u1' });
  jest.spyOn(messaging, 'getToken').mockResolvedValue(TOKEN);
  jest.spyOn(messaging, 'deleteToken').mockResolvedValue(undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
  auth.setCurrentUser(null);
});

/** Nothing logged may carry the device token. */
function expectNoTokenLogged() {
  const text = JSON.stringify(logged.mock.calls.map(([e, m]) => [String(e?.message ?? e), m]));
  expect(text).not.toContain(TOKEN);
}

describe('releaseDevicePushToken', () => {
  it("removes this device's token from the signed-in user with arrayRemove and deletes it at FCM", async () => {
    seedDoc('users/u1', { id: 'u1', messagingToken: ['tok-other-device', TOKEN] });

    await releaseDevicePushToken();

    expect(getOpLog()).toEqual([
      {
        op: 'update',
        path: 'users/u1',
        data: { messagingToken: { __fv: 'arrayRemove', items: [TOKEN] } },
      },
    ]);
    // Another device of the same user keeps getting pushes.
    expect(readDoc('users/u1')?.messagingToken).toEqual(['tok-other-device']);
    expect(messaging.deleteToken).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
  });

  it('tolerates a user doc that is already gone (account deletion), without logging', async () => {
    await expect(releaseDevicePushToken()).resolves.toBeUndefined();

    expect(messaging.deleteToken).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
  });

  it('still deletes the token at FCM when the Firestore write fails, and logs without the token', async () => {
    seedDoc('users/u1', { id: 'u1', messagingToken: [TOKEN] });
    failNext('update', Object.assign(new Error('denied'), { code: 'firestore/permission-denied' }));

    await expect(releaseDevicePushToken()).resolves.toBeUndefined();

    expect(messaging.deleteToken).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
    expectNoTokenLogged();
  });

  it('still removes the token from the user when deleting it at FCM fails', async () => {
    seedDoc('users/u1', { id: 'u1', messagingToken: [TOKEN] });
    (messaging.deleteToken as jest.Mock).mockRejectedValue(new Error('network'));

    await expect(releaseDevicePushToken()).resolves.toBeUndefined();

    expect(readDoc('users/u1')?.messagingToken).toEqual([]);
    expect(logged).toHaveBeenCalledTimes(1);
    expectNoTokenLogged();
  });

  it('writes nothing but still deletes at FCM when the token cannot be read', async () => {
    seedDoc('users/u1', { id: 'u1', messagingToken: [TOKEN] });
    (messaging.getToken as jest.Mock).mockRejectedValue(new Error('no APNs token'));

    await expect(releaseDevicePushToken()).resolves.toBeUndefined();

    expect(getOpLog()).toEqual([]);
    expect(messaging.deleteToken).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('writes nothing with nobody signed in, and still deletes at FCM', async () => {
    auth.setCurrentUser(null);

    await releaseDevicePushToken();

    expect(getOpLog()).toEqual([]);
    expect(messaging.deleteToken).toHaveBeenCalledTimes(1);
  });

  it('writes nothing when messaging hands back no token string (the web portal stand-in)', async () => {
    (messaging.getToken as jest.Mock).mockResolvedValue(() => undefined);

    await releaseDevicePushToken();

    expect(getOpLog()).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
  });

  it('gives up waiting on a write that never lands (offline), so sign-out goes ahead', async () => {
    jest.useFakeTimers();
    seedDoc('users/u1', { id: 'u1', messagingToken: [TOKEN] });
    jest.spyOn(firestore, 'updateDoc').mockReturnValue(new Promise(() => undefined));
    (messaging.deleteToken as jest.Mock).mockReturnValue(new Promise(() => undefined));

    let done = false;
    const release = releaseDevicePushToken().then(() => {
      done = true;
    });
    await jest.advanceTimersByTimeAsync(PUSH_TOKEN_STEP_TIMEOUT_MS - 1);
    expect(done).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await release;

    expect(done).toBe(true);
    // Both steps timed out; each is logged once, neither names the token.
    expect(logged).toHaveBeenCalledTimes(2);
    expectNoTokenLogged();
  });
});
