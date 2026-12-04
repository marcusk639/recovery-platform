import { deleteToken, getMessaging, getToken } from '@react-native-firebase/messaging';
import { getAuth } from '@react-native-firebase/auth';
import { removeMessagingToken } from './messagingToken';
import { logException } from '../util/logging';

/**
 * How long logout waits on each push-token step. Offline, a Firestore write
 * resolves only once the server has it, and FCM calls can hang, so without a
 * bound logout would wait for the network. Reading the token comes first and
 * the other two run side by side, so the release takes at most twice this.
 */
export const PUSH_TOKEN_STEP_TIMEOUT_MS = 2000;

const TIMED_OUT = Symbol('timed out');

async function withTimeout<T>(work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), PUSH_TOKEN_STEP_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs one step; a failure or timeout is logged by name only, never thrown. */
type ReleaseStep = 'read token' | 'remove from user' | 'delete token';

async function bestEffort(step: ReleaseStep, work: () => Promise<unknown>): Promise<unknown> {
  try {
    const result = await withTimeout(work());
    if (result === TIMED_OUT) {
      logException(new Error(`Logout push token: ${step} timed out`), 'Logout push token');
      return undefined;
    }
    return result;
  } catch (error) {
    // A missing users doc (the account was just deleted) holds no token.
    if ((error as { code?: string } | null)?.code === 'firestore/not-found') return undefined;
    logException(error, `Logout push token: ${step} failed`);
    return undefined;
  }
}

/**
 * Before logout signs out: takes this device's FCM token off the signed-in
 * user's users/{uid}.messagingToken (arrayRemove, so their other devices
 * keep theirs) and deletes the token at FCM, so it is dead even if the
 * Firestore write never lands. Splash registers a fresh token for whoever
 * signs in next. If both fail offline, the server backstop
 * (regroup/functions onUserPushTokenClaim) removes the token from this user
 * once the next user registers it.
 *
 * Never throws and never logs the token. After the token is read, the two
 * steps run side by side; each step is bounded by PUSH_TOKEN_STEP_TIMEOUT_MS,
 * so the release takes at most twice that. Offline, the arrayRemove is left
 * queued under this account's credentials and may not land until it signs
 * in again; the server backstop covers that. On the web portal messaging is
 * an inert stand-in that hands back no token string, so nothing is written.
 */
export async function releaseDevicePushToken(): Promise<void> {
  try {
    const messaging = getMessaging();
    const token = await bestEffort('read token', () => getToken(messaging));
    const uid = getAuth().currentUser?.uid;
    await Promise.all([
      typeof token === 'string' && token && uid
        ? bestEffort('remove from user', () => removeMessagingToken(uid, token))
        : undefined,
      bestEffort('delete token', () => Promise.resolve(deleteToken(messaging))),
    ]);
  } catch (error) {
    logException(error, 'Logout push token: release failed');
  }
}
