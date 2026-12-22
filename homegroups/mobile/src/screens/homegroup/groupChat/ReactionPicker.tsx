import React from 'react';
import {Animated, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {REACTIONS} from './groupChatRules';

type Props = {
  messageId: string | null;
  opacity: Animated.Value;
  onReact: (messageId: string, reaction: string) => void;
  onReply: () => void;
  onReport: () => void;
  onDelete: () => void;
  onDismiss: () => void;
};

/** The long-press sheet: reactions, then reply, report and delete. */
export function ReactionPicker({messageId, opacity, ...actions}: Props) {
  if (!messageId) {
    return null;
  }
  return (
    <Animated.View
      style={[styles.reactionPickerContainer, {opacity}]}
      testID={`chat-reaction-picker-${messageId}`}>
      <View style={styles.reactionOptions}>
        {REACTIONS.map(reaction => (
          <TouchableOpacity
            key={reaction.name}
            style={styles.reactionOption}
            onPress={() => actions.onReact(messageId, reaction.name)}
            testID={`chat-reaction-option-${reaction.name}`}>
            <Text style={styles.reactionEmoji}>{reaction.emoji}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.messageOptions}>
        <TouchableOpacity
          style={styles.messageOption}
          onPress={actions.onReply}
          testID="chat-message-option-reply">
          <Icon name="reply" size={24} color="#424242" />
          <Text style={styles.messageOptionText}>Reply</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.messageOption}
          onPress={actions.onReport}
          testID="chat-message-option-report">
          <Icon name="flag" size={24} color="#FF9800" />
          <Text style={styles.reportOptionText}>Report</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.messageOption, styles.deleteOption]}
          onPress={actions.onDelete}
          testID="chat-message-option-delete">
          <Icon name="delete" size={24} color="#F44336" />
          <Text style={styles.deleteOptionText}>Delete</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity
        style={styles.backdropOverlay}
        activeOpacity={1}
        onPress={actions.onDismiss}
        testID="chat-reaction-picker-backdrop"
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  reactionPickerContainer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
    zIndex: 1000,
  },
  reactionOptions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
  },
  reactionOption: {
    padding: 8,
  },
  reactionEmoji: {
    fontSize: 14,
  },
  messageOptions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#FFFFFF',
    paddingBottom: 24,
  },
  messageOption: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 8,
  },
  messageOptionText: {
    marginLeft: 8,
    fontSize: 16,
    color: '#424242',
  },
  deleteOption: {
    marginLeft: 16,
  },
  deleteOptionText: {
    marginLeft: 8,
    fontSize: 16,
    color: '#F44336',
  },
  reportOptionText: {
    marginLeft: 8,
    fontSize: 16,
    color: '#FF9800',
  },
  backdropOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: -1,
  },
});
