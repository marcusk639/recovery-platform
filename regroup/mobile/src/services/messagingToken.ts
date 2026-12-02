import {
  arrayRemove,
  arrayUnion,
  doc,
  serverTimestamp,
  updateDoc,
} from '@react-native-firebase/firestore';
import { userCollection } from './users';

/**
 * Adds a device's FCM token to users/{id}.messagingToken. Each of a user's
 * devices adds its own and the server pushes to all of them, so this adds to
 * the stored array rather than writing the app's copy of it, which would drop
 * a token another device added since that copy was read.
 *
 * messagingTokenAddedAt (the server's time; the rules accept nothing else)
 * tells the server's push token backstop which account registered a token
 * last (M8, functions users/pushTokenClaims.ts).
 */
export async function addMessagingToken(userId: string, token: string): Promise<void> {
  await updateDoc(doc(userCollection, userId), {
    messagingToken: arrayUnion(token),
    messagingTokenAddedAt: serverTimestamp(),
  });
}

/**
 * Removes one device's FCM token from users/{id}.messagingToken, leaving the
 * user's other devices' tokens. Logout calls it (services/pushTokenRelease.ts)
 * so the next person to sign in on this device doesn't get this user's pushes.
 */
export async function removeMessagingToken(userId: string, token: string): Promise<void> {
  await updateDoc(doc(userCollection, userId), { messagingToken: arrayRemove(token) });
}
