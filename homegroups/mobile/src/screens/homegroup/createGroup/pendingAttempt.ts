import AsyncStorage from '@react-native-async-storage/async-storage';
import {logger} from '../../../utils/logger';

/**
 * The create-group attempt ID, persisted per user until its group is known
 * to exist. createGroupWithSubscription dedupes on it, so a wizard reopened
 * after the app was killed, or the screen was left, before the result came
 * back retries the same attempt: the server returns the group the first try
 * may have created instead of creating and billing a second one.
 */

const ATTEMPT_ID = /^[A-Za-z0-9_-]{8,64}$/;
const keyFor = (uid: string) => `createGroup.pendingAttempt.${uid}`;

/**
 * A new ID. It only needs to be unique per user: the server scopes it to
 * the caller's uid.
 */
export function newAttemptId(): string {
  const random = Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}-${random}`;
}

/**
 * The user's pending attempt ID, or a new one, stored. If storage fails the
 * ID still works for this wizard; it just will not survive a restart.
 */
export async function pendingAttemptId(uid: string): Promise<string> {
  try {
    const stored = await AsyncStorage.getItem(keyFor(uid));
    if (stored && ATTEMPT_ID.test(stored)) {
      return stored;
    }
    const fresh = newAttemptId();
    await AsyncStorage.setItem(keyFor(uid), fresh);
    return fresh;
  } catch (error) {
    logger.warn('Could not persist the create-group attempt', error);
    return newAttemptId();
  }
}

/** Forgets the attempt once its group exists, so the next one is new. */
export async function clearPendingAttempt(uid: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(keyFor(uid));
  } catch (error) {
    logger.warn('Could not clear the create-group attempt', error);
  }
}
