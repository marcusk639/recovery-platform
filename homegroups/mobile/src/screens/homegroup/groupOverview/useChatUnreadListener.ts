import {useEffect} from 'react';
import auth from '@react-native-firebase/auth';
import firestore from '@react-native-firebase/firestore';
import {useAppDispatch} from '../../../store';
import {fetchUnreadCount} from '../../../store/slices/chatSlice';

/**
 * Refetches the group chat unread count when a new message lands.
 *
 * Scoped to lastMessageAt so typing-indicator writes to the same document
 * (which touch a different field, `typing`) don't trigger a refetch on every
 * keystroke of every typing member.
 */
export function useChatUnreadListener(groupId: string) {
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (!auth().currentUser) {
      return;
    }
    let lastKnownMessageAt: number | null = null;
    return firestore()
      .collection('group_chats')
      .doc(groupId)
      .onSnapshot(snapshot => {
        if (!snapshot.exists) {
          return;
        }
        const lastMessageAt =
          snapshot.data()?.lastMessageAt?.toMillis?.() ?? null;
        if (lastMessageAt !== null && lastMessageAt !== lastKnownMessageAt) {
          lastKnownMessageAt = lastMessageAt;
          dispatch(fetchUnreadCount(groupId));
        }
      });
  }, [groupId, dispatch]);
}
