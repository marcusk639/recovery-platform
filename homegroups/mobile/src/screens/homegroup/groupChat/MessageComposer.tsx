import React from 'react';
import {
  Animated,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {TextInputInstance} from 'react-native';
import type {ChatMessage} from '../../../models/ChatModel';
import {typingLabel} from './groupChatRules';

type Props = {
  inputRef: React.RefObject<TextInputInstance | null>;
  inputHeight: Animated.Value;
  messageText: string;
  replyingTo: ChatMessage | null;
  onChangeText: (text: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  onSend: () => void;
  onCancelReply: () => void;
  onAttach: () => void;
};

/** "Alice is typing..." line above the composer, when anyone else is. */
export function TypingIndicator({names}: {names: string[]}) {
  if (names.length === 0) {
    return null;
  }
  return (
    <View style={styles.typingIndicator}>
      <Text style={styles.typingText}>{typingLabel(names)}</Text>
    </View>
  );
}

function ReplyBanner({
  message,
  onCancel,
}: {
  message: ChatMessage;
  onCancel: () => void;
}) {
  return (
    <View style={styles.replyInputContainer} testID="chat-replying-to-banner">
      <View style={styles.replyInputContent}>
        <Text style={styles.replyInputLabel}>
          Replying to {message.senderName}
        </Text>
        <Text style={styles.replyInputText} numberOfLines={1}>
          {message.text}
        </Text>
      </View>
      <TouchableOpacity
        style={styles.cancelReplyButton}
        onPress={onCancel}
        testID="chat-cancel-reply-button">
        <Icon name="close" size={16} color="#9E9E9E" />
      </TouchableOpacity>
    </View>
  );
}

/** The input area: reply banner, attach button, text input and send. */
export function MessageComposer(props: Props) {
  const canSend = !!props.messageText.trim();
  return (
    <View style={styles.inputContainer}>
      {props.replyingTo && (
        <ReplyBanner
          message={props.replyingTo}
          onCancel={props.onCancelReply}
        />
      )}

      <View style={styles.inputRow}>
        <TouchableOpacity
          style={styles.attachButton}
          onPress={props.onAttach}
          testID="chat-attach-button">
          <Icon name="plus" size={24} color="#2196F3" />
        </TouchableOpacity>

        <Animated.View
          style={[styles.textInputContainer, {height: props.inputHeight}]}>
          <TextInput
            ref={props.inputRef}
            style={styles.textInput}
            placeholder="Type a message..."
            value={props.messageText}
            onChangeText={props.onChangeText}
            multiline
            onFocus={props.onFocus}
            onBlur={props.onBlur}
            testID="chat-message-input"
          />
        </Animated.View>

        <TouchableOpacity
          style={styles.sendButton}
          onPress={props.onSend}
          disabled={!canSend}
          testID="chat-send-button">
          <Icon name="send" size={24} color={canSend ? '#2196F3' : '#BDBDBD'} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  typingIndicator: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    backgroundColor: '#FFFFFF',
  },
  typingText: {
    fontSize: 12,
    color: '#9E9E9E',
    fontStyle: 'italic',
  },
  inputContainer: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
    padding: 8,
  },
  replyInputContainer: {
    flexDirection: 'row',
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
    alignItems: 'center',
  },
  replyInputContent: {
    flex: 1,
  },
  replyInputLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2196F3',
  },
  replyInputText: {
    fontSize: 12,
    color: '#757575',
  },
  cancelReplyButton: {
    padding: 4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  attachButton: {
    padding: 8,
    marginRight: 8,
  },
  textInputContainer: {
    flex: 1,
    backgroundColor: '#F5F5F5',
    borderRadius: 20,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  textInput: {
    fontSize: 16,
    maxHeight: 100,
    color: '#212121',
  },
  sendButton: {
    padding: 8,
    marginLeft: 8,
  },
});
