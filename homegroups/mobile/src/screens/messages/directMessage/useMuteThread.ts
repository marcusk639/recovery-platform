import {useCallback, useEffect, useState} from 'react';
import {Alert} from 'react-native';
import type {User} from '@react-native-firebase/auth';
import {
  arrayRemove,
  arrayUnion,
  doc,
  getDoc,
  getFirestore,
  updateDoc,
} from '@react-native-firebase/firestore';

/**
 * Whether this thread is in the signed-in user's `users/{uid}.mutedThreads`,
 * and a toggle that adds or removes it.
 */
export function useMuteThread(currentUser: User | null, threadId: string) {
  const [isMuted, setIsMuted] = useState(false);
  const uid = currentUser?.uid;

  // Load mute state on mount
  useEffect(() => {
    if (uid === undefined || !threadId) return;
    getDoc(doc(getFirestore(), 'users', uid))
      .then(userDoc => {
        const mutedThreads: string[] = userDoc.data()?.mutedThreads || [];
        setIsMuted(mutedThreads.includes(threadId));
      })
      .catch(() => {});
  }, [uid, threadId]);

  // Toggle mute for this thread
  const handleToggleMute = useCallback(async () => {
    if (!currentUser || !threadId) return;
    const userRef = doc(getFirestore(), 'users', currentUser.uid);
    try {
      if (isMuted) {
        await updateDoc(userRef, {
          mutedThreads: arrayRemove(threadId),
        });
        setIsMuted(false);
      } else {
        await updateDoc(userRef, {
          mutedThreads: arrayUnion(threadId),
        });
        setIsMuted(true);
      }
    } catch {
      Alert.alert('Error', 'Failed to update mute settings.');
    }
  }, [currentUser, threadId, isMuted]);

  return {isMuted, handleToggleMute};
}
