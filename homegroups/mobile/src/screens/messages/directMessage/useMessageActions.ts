import {useRef, useState} from 'react';
import type {RefObject} from 'react';
import {Alert, Animated} from 'react-native';
import {showMessage} from 'react-native-flash-message';
import {useAppDispatch} from '../../../store';
import {
  addReaction,
  deleteMessage,
} from '../../../store/slices/directMessagesSlice';
import type {DirectMessage} from '../../../types';
import {logger} from '../../../utils/logger';

/**
 * The long-press menu (selected message, its fade, reactions, delete, reply,
 * report), the report modal's target and the full-screen image.
 */
export function useMessageActions({
  threadId,
  setReplyingTo,
  messageInputRef,
}: {
  threadId: string;
  setReplyingTo: (message: DirectMessage | null) => void;
  messageInputRef: RefObject<any>;
}) {
  const dispatch = useAppDispatch();
  const [selectedMessage, setSelectedMessage] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [reportModalVisible, setReportModalVisible] = useState(false);
  const [messageToReport, setMessageToReport] = useState<DirectMessage | null>(
    null,
  );
  const fadeAnim = useRef(new Animated.Value(0)).current;

  // Handle message long press
  const handleMessageLongPress = (messageId: string) => {
    setSelectedMessage(messageId);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  };

  // Handle adding a reaction
  const handleAddReaction = async (messageId: string, reaction: string) => {
    try {
      if (!threadId) return;

      await dispatch(
        addReaction({threadId, messageId, reactionType: reaction}),
      ).unwrap();

      setSelectedMessage(null);
      fadeAnim.setValue(0);
    } catch (error) {
      logger.error('Error adding reaction', error);
      Alert.alert('Error', 'Failed to add reaction. Please try again.');
    }
  };

  // Handle message delete
  const handleDeleteMessage = async (messageId: string) => {
    Alert.alert(
      'Delete Message',
      'Are you sure you want to delete this message?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
          onPress: () => {
            setSelectedMessage(null);
            fadeAnim.setValue(0);
          },
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (!threadId) return;

              await dispatch(deleteMessage({threadId, messageId})).unwrap();

              setSelectedMessage(null);
              fadeAnim.setValue(0);
              showMessage({
                message: 'Message deleted',
                type: 'info',
                duration: 3000,
              });
            } catch (error) {
              logger.error('Error deleting message', error);
              Alert.alert(
                'Error',
                'Failed to delete message. Please try again.',
              );
            }
          },
        },
      ],
    );
  };

  // Handle reply to message
  const handleReplyToMessage = (message: DirectMessage) => {
    setReplyingTo(message);
    setSelectedMessage(null);
    fadeAnim.setValue(0);
    messageInputRef.current?.focus();
  };

  // Handle report message
  const handleReportMessage = (message: DirectMessage) => {
    setMessageToReport(message);
    setReportModalVisible(true);
    setSelectedMessage(null);
    fadeAnim.setValue(0);
  };

  // Close reaction picker
  const closeReactionPicker = () => {
    setSelectedMessage(null);
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 200,
      useNativeDriver: true,
    }).start();
  };

  const closeReportModal = () => {
    setReportModalVisible(false);
    setMessageToReport(null);
  };

  return {
    selectedMessage,
    selectedImage,
    reportModalVisible,
    messageToReport,
    fadeAnim,
    handleMessageLongPress,
    handleAddReaction,
    handleDeleteMessage,
    handleReplyToMessage,
    handleReportMessage,
    // Handle image press
    handleImagePress: (imageUrl: string) => setSelectedImage(imageUrl),
    // Close image viewer
    closeImageViewer: () => setSelectedImage(null),
    closeReactionPicker,
    closeReportModal,
  };
}
