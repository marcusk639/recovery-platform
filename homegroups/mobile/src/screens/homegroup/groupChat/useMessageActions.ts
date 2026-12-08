import {useRef, useState} from 'react';
import {Alert, Animated} from 'react-native';
import {showMessage} from 'react-native-flash-message';
import type {ChatMessage} from '../../../models/ChatModel';
import {useAppDispatch} from '../../../store';
import {addReaction, deleteMessage} from '../../../store/slices/chatSlice';
import {logger} from '../../../utils/logger';

type ActionOptions = {
  groupId: string;
  messages: ChatMessage[];
  currentUid: string | undefined;
  onReply: (message: ChatMessage) => void;
};

const fadeTo = (value: Animated.Value, toValue: number) =>
  Animated.timing(value, {toValue, duration: 200, useNativeDriver: true});

/**
 * The long-press picker on a message (reactions, reply, report, delete) and
 * the report modal it opens.
 */
export function useMessageActions(options: ActionOptions) {
  const {groupId, messages, currentUid, onReply} = options;
  const dispatch = useAppDispatch();
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null);
  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [messageToReport, setMessageToReport] = useState<ChatMessage | null>(
    null,
  );

  const closePicker = () => {
    setSelectedMessage(null);
    fadeAnim.setValue(0);
  };
  const findSelected = () => messages.find(m => m.id === selectedMessage);

  const handleAddReaction = async (messageId: string, reaction: string) => {
    try {
      await dispatch(
        addReaction({groupId, messageId, reactionType: reaction}),
      ).unwrap();
      closePicker();
    } catch (error) {
      logger.error('Adding a chat reaction', error);
      Alert.alert('Error', 'Failed to add reaction. Please try again.');
    }
  };

  const removeMessage = async (messageId: string) => {
    try {
      await dispatch(deleteMessage({groupId, messageId})).unwrap();
      closePicker();
      showMessage({message: 'Message deleted', type: 'info', duration: 3000});
    } catch (error) {
      logger.error('Deleting a chat message', error);
      Alert.alert('Error', 'Failed to delete message. Please try again.');
    }
  };

  const confirmDelete = (messageId: string) => {
    Alert.alert(
      'Delete Message',
      'Are you sure you want to delete this message?',
      [
        {text: 'Cancel', style: 'cancel', onPress: closePicker},
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => removeMessage(messageId),
        },
      ],
    );
  };

  const reportSelected = () => {
    const message = findSelected();
    if (message && message.senderId !== currentUid) {
      setMessageToReport(message);
      closePicker();
      setReportModalVisible(true);
      return;
    }
    showMessage({
      message: 'Cannot report',
      description: 'You cannot report your own messages',
      type: 'warning',
    });
    closePicker();
  };

  const replyToSelected = () => {
    const message = findSelected();
    if (message) {
      onReply(message);
      closePicker();
    }
  };

  return {
    fadeAnim,
    selectedMessage,
    openPicker: (messageId: string) => {
      setSelectedMessage(messageId);
      fadeTo(fadeAnim, 1).start();
    },
    dismissPicker: () => {
      setSelectedMessage(null);
      fadeTo(fadeAnim, 0).start();
    },
    handleAddReaction,
    replyToSelected,
    reportSelected,
    deleteSelected: () => selectedMessage && confirmDelete(selectedMessage),
    report: {
      visible: reportModalVisible,
      message: messageToReport,
      close: () => {
        setReportModalVisible(false);
        setMessageToReport(null);
      },
    },
  };
}
