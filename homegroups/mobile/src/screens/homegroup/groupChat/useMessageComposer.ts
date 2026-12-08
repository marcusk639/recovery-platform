import {useRef, useState} from 'react';
import {Alert, Animated, type TextInput} from 'react-native';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import type {ChatMessage} from '../../../models/ChatModel';
import {useAppDispatch} from '../../../store';
import {
  addOptimisticMessage,
  removeOptimisticMessage,
  sendMessage,
} from '../../../store/slices/chatSlice';
import {logger} from '../../../utils/logger';
import {
  buildOptimisticMessage,
  findMentionedUserIds,
  tempMessageId,
  type NamedMember,
} from './groupChatRules';

type Dispatch = ReturnType<typeof useAppDispatch>;

type ComposerOptions = {
  groupId: string;
  members: NamedMember[];
  currentUser: FirebaseAuthTypes.User | null;
  typing: {onTyped: () => void; clearTypingIndicator: () => void};
  scrollToEnd: () => void;
};

/** Sends the message, removing its optimistic copy if the send fails. */
async function sendOrRollBack(
  dispatch: Dispatch,
  message: Parameters<typeof sendMessage>[0],
  optimisticId: string,
) {
  try {
    await dispatch(sendMessage(message)).unwrap();
  } catch (error) {
    dispatch(
      removeOptimisticMessage({
        groupId: message.groupId,
        messageId: optimisticId,
      }),
    );
    throw error;
  }
}

const animateHeight = (value: Animated.Value, toValue: number) =>
  Animated.timing(value, {
    toValue,
    duration: 200,
    useNativeDriver: false,
  }).start();

/** The message input: its text, the message being replied to, and sending. */
export function useMessageComposer(options: ComposerOptions) {
  const {groupId, members, currentUser, typing, scrollToEnd} = options;
  const dispatch = useAppDispatch();
  const inputRef = useRef<TextInput>(null);
  const inputHeight = useRef(new Animated.Value(50)).current;
  const [messageText, setMessageText] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);

  const handleTyping = (text: string) => {
    setMessageText(text);
    typing.onTyped();
  };

  const handleSendMessage = async () => {
    const text = messageText.trim();
    if (!text) {
      return;
    }
    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to send messages');
      return;
    }
    typing.clearTypingIndicator();
    const mentionedUserIds = findMentionedUserIds(text, members);
    // Cleared a second time, as the screen always has.
    typing.clearTypingIndicator();

    try {
      const replyToMessageId = replyingTo ? replyingTo.id : null;
      const optimistic = buildOptimisticMessage({
        id: tempMessageId(Date.now(), Math.random()),
        groupId,
        user: currentUser,
        text,
        sentAt: Date.now(),
        replyingTo,
        mentionedUserIds,
      });
      dispatch(addOptimisticMessage({groupId, message: optimistic}));
      setMessageText('');
      setReplyingTo(null);
      setTimeout(scrollToEnd, 100);
      await sendOrRollBack(
        dispatch,
        {groupId, text, replyToMessageId, mentionedUserIds},
        optimistic.id,
      );
    } catch (error) {
      logger.error('Sending a chat message', error);
      Alert.alert('Error', 'Failed to send message. Please try again.');
    }
  };

  const startReply = (message: ChatMessage) => {
    setReplyingTo(message);
    inputRef.current?.focus();
  };

  return {
    inputRef,
    inputHeight,
    messageText,
    replyingTo,
    handleTyping,
    handleSendMessage,
    startReply,
    cancelReply: () => setReplyingTo(null),
    handleInputFocus: () => animateHeight(inputHeight, 60),
    handleInputBlur: () => {
      if (!messageText) {
        animateHeight(inputHeight, 50);
      }
    },
  };
}
