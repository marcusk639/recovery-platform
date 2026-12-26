import React from 'react';
import {Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

/** The list's empty state: an invitation to write the first message. */
export function EmptyConversation({otherUserName}: {otherUserName: string}) {
  return (
    <View style={styles.emptyContainer}>
      <Icon name="message-text-outline" size={64} color="#E0E0E0" />
      <Text style={styles.emptyText}>Start the conversation</Text>
      <Text style={styles.emptySubtext}>
        Send a message to {otherUserName} to begin chatting. Your messages are
        private between the two of you.
      </Text>
    </View>
  );
}
