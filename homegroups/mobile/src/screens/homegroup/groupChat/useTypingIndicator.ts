import {useEffect, useRef, useState} from 'react';
import {
  deleteField,
  doc,
  getFirestore,
  onSnapshot,
  setDoc,
  Timestamp,
  updateDoc,
} from '@react-native-firebase/firestore';
import type {User} from '@react-native-firebase/auth';
import {othersTyping, type TypingMap} from './groupChatRules';

// At most one write per 1.5s: a write on every keystroke was fanning out into
// GroupOverviewScreen's unread-count listener on this same document.
const WRITE_THROTTLE_MS = 1500;
const IDLE_CLEAR_MS = 5000;

const chatDoc = (groupId: string) =>
  doc(getFirestore(), 'group_chats', groupId);

/** Removes the user's typing entry. Non-critical, so failures are ignored. */
function deleteTypingEntry(groupId: string, uid: string) {
  updateDoc(chatDoc(groupId), {[`typing.${uid}`]: deleteField()}).catch(
    () => {},
  );
}

function writeTypingEntry(groupId: string, user: User) {
  setDoc(
    chatDoc(groupId),
    {
      typing: {
        [user.uid]: {
          name: user.displayName || 'Someone',
          at: Timestamp.now(),
        },
      },
    },
    {merge: true},
  ).catch(() => {});
}

/**
 * The typing indicator on group_chats/{groupId}: who else is typing, and the
 * current user's own entry (throttled writes, cleared when idle or unmounted).
 */
export function useTypingIndicator(groupId: string, currentUser: User | null) {
  const [otherTypers, setOtherTypers] = useState<string[]>([]);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingWriteRef = useRef(0);

  useEffect(() => {
    if (!groupId || !currentUser) {
      return;
    }
    const unsubscribe = onSnapshot(
      chatDoc(groupId),
      snap => {
        if (!snap.exists()) {
          return;
        }
        const typing: TypingMap = snap.data()?.typing || {};
        setOtherTypers(othersTyping(typing, currentUser.uid, Date.now()));
      },
      () => {
        // Ignore snapshot errors for non-critical feature
      },
    );

    return () => {
      unsubscribe();
      deleteTypingEntry(groupId, currentUser.uid);
      if (typingTimerRef.current) {
        clearTimeout(typingTimerRef.current);
      }
    };
  }, [groupId, currentUser?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Call on every text change. */
  const onTyped = () => {
    if (!currentUser || !groupId) {
      return;
    }
    const now = Date.now();
    if (now - lastTypingWriteRef.current >= WRITE_THROTTLE_MS) {
      lastTypingWriteRef.current = now;
      writeTypingEntry(groupId, currentUser);
    }
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
    }
    typingTimerRef.current = setTimeout(
      () => deleteTypingEntry(groupId, currentUser.uid),
      IDLE_CLEAR_MS,
    );
  };

  const clearTypingIndicator = () => {
    if (typingTimerRef.current) {
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = null;
    }
    if (currentUser && groupId) {
      deleteTypingEntry(groupId, currentUser.uid);
    }
  };

  return {otherTypers, onTyped, clearTypingIndicator};
}
