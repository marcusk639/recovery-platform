import {useCallback, useEffect} from 'react';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import {ChatModel, type ChatMessage} from '../../../models/ChatModel';
import {useAppDispatch} from '../../../store';
import {markMessageAsRead, setMessages} from '../../../store/slices/chatSlice';
import {logger} from '../../../utils/logger';
import {unreadFromOthers} from './groupChatRules';

/**
 * Streams the group's messages into the store once the first load is done,
 * marking messages from others as read as they arrive.
 */
export function useLiveMessages(
  groupId: string,
  status: string,
  currentUser: FirebaseAuthTypes.User | null,
) {
  const dispatch = useAppDispatch();

  const markNewMessagesAsRead = useCallback(
    (messages: ChatMessage[]) => {
      if (!currentUser) {
        return;
      }
      for (const msg of unreadFromOthers(messages, currentUser.uid)) {
        try {
          dispatch(markMessageAsRead({groupId, messageId: msg.id}));
        } catch (error) {
          logger.error('Marking a chat message as read', error);
        }
      }
    },
    [groupId, dispatch], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (status === 'loading') {
      return;
    }
    const unsubscribe = ChatModel.listenForMessages(
      groupId,
      updatedMessages => {
        dispatch(setMessages({groupId, messages: updatedMessages}));
        markNewMessagesAsRead(updatedMessages);
      },
    );
    return () => {
      if (unsubscribe) {
        unsubscribe();
      }
    };
  }, [groupId, status, dispatch]); // eslint-disable-line react-hooks/exhaustive-deps
}
