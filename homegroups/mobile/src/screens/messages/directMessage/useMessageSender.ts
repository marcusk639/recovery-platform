import {useState} from 'react';
import type {RefObject} from 'react';
import {Alert} from 'react-native';
import type {FlatList} from 'react-native';
import type {User} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {
  addOptimisticMessage,
  removeOptimisticMessage,
  sendMessage,
} from '../../../store/slices/directMessagesSlice';
import type {DirectMessage} from '../../../types';
import {logger} from '../../../utils/logger';
import {buildOptimisticMessage, tempMessageId} from './directMessageRules';

/**
 * The composer's text and reply target, and the send: an optimistic message
 * goes into the store at once and is removed again if the send fails.
 */
export function useMessageSender(
  currentUser: User | null,
  threadId: string,
  flatListRef: RefObject<FlatList | null>,
) {
  const dispatch = useAppDispatch();
  const [messageText, setMessageText] = useState('');
  const [replyingTo, setReplyingTo] = useState<DirectMessage | null>(null);

  // Handle sending a message
  const handleSendMessage = async () => {
    const currentMessage = messageText.trim();
    if (!currentMessage) return;

    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to send messages');
      return;
    }

    try {
      if (!threadId) {
        Alert.alert('Error', 'Thread not initialized');
        return;
      }

      const replyToId = replyingTo ? replyingTo.id : null;

      // Create optimistic message
      const tempId = tempMessageId(Date.now(), Math.random());
      const optimisticMessage = buildOptimisticMessage({
        id: tempId,
        threadId,
        sender: currentUser,
        text: currentMessage,
        replyingTo,
        sentAt: Date.now(),
      });

      // Add optimistic message immediately
      dispatch(addOptimisticMessage({threadId, message: optimisticMessage}));

      // Clear input immediately for better UX
      setMessageText('');
      setReplyingTo(null);

      // Scroll to show the optimistic message
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({animated: true});
      }, 100);

      // Send the actual message
      try {
        await dispatch(
          sendMessage({
            threadId,
            text: currentMessage,
            replyToMessageId: replyToId,
          }),
        ).unwrap();
        // Optimistic message will be replaced by the real message from the listener or thunk
      } catch (error) {
        // Remove optimistic message on error
        dispatch(removeOptimisticMessage({threadId, messageId: tempId}));
        throw error;
      }
    } catch (error) {
      logger.error('Error sending message', error);
      Alert.alert('Error', 'Failed to send message. Please try again.');
    }
  };

  return {
    messageText,
    setMessageText,
    replyingTo,
    setReplyingTo,
    handleSendMessage,
  };
}
