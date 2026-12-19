import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import FastImage from 'react-native-fast-image';
import type {ChatMessage} from '../../../models/ChatModel';
import {reactionEmoji} from './groupChatRules';

/** The sender avatar, reply quote and reaction row of a message bubble. */
export function Avatar({
  item,
  onPress,
}: {
  item: ChatMessage;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.avatarContainer} onPress={onPress}>
      {item.senderPhotoURL ? (
        <FastImage source={{uri: item.senderPhotoURL}} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.defaultAvatar]}>
          <Text style={styles.avatarText}>
            {item.senderName.charAt(0).toUpperCase()}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

export function ReplyQuote({
  replyTo,
}: {
  replyTo: NonNullable<ChatMessage['replyTo']>;
}) {
  return (
    <View style={styles.replyContainer}>
      <View style={styles.replyLine} />
      <View style={styles.replyContent}>
        <Text style={styles.replyName}>{replyTo.senderName}</Text>
        <Text style={styles.replyText} numberOfLines={1}>
          {replyTo.text}
        </Text>
      </View>
    </View>
  );
}

export function ReactionsRow({
  reactions,
}: {
  reactions: ChatMessage['reactions'];
}) {
  return (
    <View style={styles.reactionsContainer}>
      {reactions &&
        Object.entries(reactions).map(([reaction, users]) => {
          if (users.length === 0) {
            return null;
          }
          return (
            <View key={reaction} style={styles.reactionBubble}>
              <Text style={styles.reactionEmoji}>
                {reactionEmoji(reaction)}
              </Text>
              <Text style={styles.reactionCount}>{users.length}</Text>
            </View>
          );
        })}
    </View>
  );
}

const styles = StyleSheet.create({
  avatarContainer: {
    marginRight: 8,
    alignSelf: 'flex-end',
  },
  avatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
  },
  defaultAvatar: {
    backgroundColor: '#2196F3',
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  reactionsContainer: {
    flexDirection: 'row',
    marginTop: 4,
    flexWrap: 'wrap',
  },
  reactionBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 10,
    marginRight: 4,
    marginBottom: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 1,
    elevation: 1,
  },
  reactionEmoji: {
    fontSize: 14,
  },
  reactionCount: {
    fontSize: 12,
    marginLeft: 2,
    color: '#616161',
  },
  replyContainer: {
    flexDirection: 'row',
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  replyLine: {
    width: 2,
    backgroundColor: '#2196F3',
    marginRight: 8,
    borderRadius: 1,
  },
  replyContent: {
    flex: 1,
  },
  replyName: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#2196F3',
    marginBottom: 2,
  },
  replyText: {
    fontSize: 12,
    color: '#757575',
  },
});
