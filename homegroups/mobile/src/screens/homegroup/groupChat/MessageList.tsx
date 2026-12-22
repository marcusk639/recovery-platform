import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  type ListRenderItem,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ChatMessage} from '../../../models/ChatModel';
import {canLoadEarlier, shouldLoadEarlierOnDrag} from './groupChatRules';
import {shared} from './styles';

type Props = {
  listRef: React.RefObject<FlatList | null>;
  messages: ChatMessage[];
  isLoading: boolean;
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
  renderItem: ListRenderItem<ChatMessage>;
};

function EarlierMessagesHeader(props: {
  loadingEarlier: boolean;
  onLoadEarlier: () => void;
}) {
  if (props.loadingEarlier) {
    return (
      <View style={styles.loadingEarlierContainer}>
        <ActivityIndicator size="small" color="#2196F3" />
        <Text style={styles.loadingEarlierText}>
          Loading earlier messages...
        </Text>
      </View>
    );
  }
  return (
    <TouchableOpacity
      style={styles.loadEarlierButton}
      onPress={props.onLoadEarlier}>
      <Text style={styles.loadEarlierText}>Load earlier messages</Text>
    </TouchableOpacity>
  );
}

function EmptyChat() {
  return (
    <View style={styles.emptyContainer}>
      <Icon name="chat-outline" size={64} color="#E0E0E0" />
      <Text style={styles.emptyText}>No messages yet</Text>
      <Text style={shared.emptySubtext}>
        Start the conversation! Share what's on your mind or send a greeting to
        your group members.
      </Text>
    </View>
  );
}

/** The loader on first load, otherwise the message list. */
export function MessageList(props: Props) {
  const {messages, loadingEarlier, onLoadEarlier} = props;
  if (props.isLoading && messages.length === 0) {
    return (
      <View style={shared.loadingContainer} testID="chat-loader">
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={shared.loadingText}>Loading messages...</Text>
      </View>
    );
  }
  return (
    <FlatList
      ref={props.listRef}
      data={messages}
      renderItem={props.renderItem}
      keyExtractor={item => item.id}
      testID="chat-message-list"
      contentContainerStyle={styles.messagesList}
      inverted={false}
      onScrollBeginDrag={({nativeEvent}) => {
        // Load earlier messages when user scrolls to top
        if (
          shouldLoadEarlierOnDrag(
            nativeEvent.contentOffset.y,
            loadingEarlier,
            messages.length,
          )
        ) {
          onLoadEarlier();
        }
      }}
      ListHeaderComponent={
        loadingEarlier || canLoadEarlier(messages.length) ? (
          <EarlierMessagesHeader
            loadingEarlier={loadingEarlier}
            onLoadEarlier={onLoadEarlier}
          />
        ) : undefined
      }
      ListEmptyComponent={<EmptyChat />}
    />
  );
}

const styles = StyleSheet.create({
  messagesList: {
    padding: 12,
    paddingBottom: 16,
  },
  loadingEarlierContainer: {
    padding: 12,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
  },
  loadingEarlierText: {
    marginLeft: 8,
    fontSize: 14,
    color: '#757575',
  },
  loadEarlierButton: {
    padding: 12,
    alignItems: 'center',
  },
  loadEarlierText: {
    fontSize: 14,
    color: '#2196F3',
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    padding: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 60,
  },
  emptyText: {
    fontSize: 20,
    fontWeight: '600',
    color: '#616161',
    marginTop: 16,
    marginBottom: 8,
  },
});
