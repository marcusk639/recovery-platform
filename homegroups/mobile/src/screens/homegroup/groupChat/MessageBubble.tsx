import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import type {ChatMessage} from '../../../models/ChatModel';
import {MessageAttachments} from './MessageAttachments';
import {MessageText} from './MessageText';
import {Avatar, ReactionsRow, ReplyQuote} from './BubbleParts';
import {
  formatMessageTime,
  totalReactions,
  type NamedMember,
} from './groupChatRules';

type Props = {
  item: ChatMessage;
  currentUid: string | undefined;
  members: NamedMember[];
  isSelected: boolean;
  onLongPress: (messageId: string) => void;
  onStartDirectMessage: (senderId: string, senderName: string) => void;
  onImagePress: (url: string) => void;
};

/** One chat message: avatar, sender, reply quote, text, attachments, reactions. */
export function MessageBubble(props: Props) {
  const {item, currentUid, members, isSelected} = props;
  const isCurrentUser = item.senderId === currentUid;
  const isSystem = item.senderId === 'system';
  const showSender = !isCurrentUser && !isSystem;
  const startDirectMessage = () =>
    props.onStartDirectMessage(item.senderId, item.senderName);

  return (
    <Pressable
      onLongPress={() => !isSystem && props.onLongPress(item.id)}
      testID={`chat-message-${item.id}`}
      style={[
        styles.messageBubbleContainer,
        isCurrentUser
          ? styles.userMessageContainer
          : styles.otherMessageContainer,
        isSystem && styles.systemMessageContainer,
      ]}>
      {showSender && <Avatar item={item} onPress={startDirectMessage} />}

      <View
        style={[
          styles.messageBubble,
          isCurrentUser ? styles.userBubble : styles.otherBubble,
          isSystem && styles.systemBubble,
          isSelected && styles.selectedBubble,
        ]}>
        {showSender && (
          <TouchableOpacity onPress={startDirectMessage}>
            <Text style={styles.senderName}>{item.senderName}</Text>
          </TouchableOpacity>
        )}

        {item.replyTo && <ReplyQuote replyTo={item.replyTo} />}

        {item.text && (
          <Text
            style={[styles.messageText, isSystem && styles.systemMessageText]}
            testID={`chat-message-text-${item.id}`}>
            <MessageText
              text={item.text}
              members={members}
              currentUid={currentUid}
            />
          </Text>
        )}

        <MessageAttachments
          messageId={item.id}
          attachments={item.attachments}
          onImagePress={props.onImagePress}
        />

        <Text
          style={[
            styles.timestamp,
            isCurrentUser ? styles.userTimestamp : styles.otherTimestamp,
            isSystem && styles.systemTimestamp,
          ]}>
          {formatMessageTime(item.sentAt)}
        </Text>

        {totalReactions(item.reactions) > 0 && (
          <ReactionsRow reactions={item.reactions} />
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  messageBubbleContainer: {
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
    maxWidth: '85%',
  },
  userMessageContainer: {
    alignSelf: 'flex-end',
    flexDirection: 'row-reverse',
  },
  otherMessageContainer: {
    alignSelf: 'flex-start',
  },
  systemMessageContainer: {
    alignSelf: 'center',
    marginVertical: 16,
    maxWidth: '90%',
  },
  messageBubble: {
    padding: 12,
    borderRadius: 18,
    maxWidth: '100%',
  },
  userBubble: {
    backgroundColor: '#E3F2FD',
    borderBottomRightRadius: 4,
  },
  otherBubble: {
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.05,
    shadowRadius: 1,
    elevation: 1,
  },
  systemBubble: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  selectedBubble: {
    backgroundColor: '#E8F5E9',
  },
  senderName: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2196F3',
    marginBottom: 4,
  },
  messageText: {
    fontSize: 16,
    color: '#212121',
    lineHeight: 22,
  },
  systemMessageText: {
    fontSize: 14,
    color: '#757575',
    fontStyle: 'italic',
    textAlign: 'center',
  },
  timestamp: {
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  userTimestamp: {
    color: '#78909C',
  },
  otherTimestamp: {
    color: '#9E9E9E',
  },
  systemTimestamp: {
    display: 'none',
  },
});
