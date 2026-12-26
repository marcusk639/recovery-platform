import {useCallback, useEffect} from 'react';
import type {User} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {
  markMessageAsRead,
  setMessages,
} from '../../../store/slices/directMessagesSlice';
import {DirectMessageModel} from '../../../models/DirectMessageModel';
import type {DirectMessage} from '../../../types';
import {logger} from '../../../utils/logger';
import {unreadFromOthers} from './directMessageRules';

/**
 * After the initial load, listens to the thread's latest 50 messages, stores
 * each delivery and marks the other person's unread messages as read.
 * Unsubscribes on unmount or when the thread changes.
 */
export function useLiveMessages(
  currentUser: User | null,
  threadId: string,
  initialLoadComplete: boolean,
) {
  const dispatch = useAppDispatch();

  // Mark new messages as read
  const markNewMessagesAsRead = useCallback(
    async (messagesToMark: DirectMessage[]) => {
      if (!currentUser || !threadId) return;

      const unreadMessages = unreadFromOthers(messagesToMark, currentUser.uid);

      for (const msg of unreadMessages) {
        try {
          dispatch(markMessageAsRead({threadId, messageId: msg.id}));
        } catch (error) {
          logger.error('Error marking message as read', error);
        }
      }
    },
    [threadId, dispatch, currentUser],
  );

  // Set up real-time listener - only after initial load completes
  useEffect(() => {
    if (!threadId || !initialLoadComplete) return;

    let unsubscribe: (() => void) | null = null;

    unsubscribe = DirectMessageModel.listenForMessages(
      threadId,
      updatedMessages => {
        dispatch(setMessages({threadId, messages: updatedMessages}));
        markNewMessagesAsRead(updatedMessages);
      },
      {limit: 50}, // Configurable limit for active conversations
    );

    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [threadId, initialLoadComplete, dispatch, markNewMessagesAsRead]);
}
