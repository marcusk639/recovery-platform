import React, {useState, useEffect, useRef} from 'react';
import {
  View,
  FlatList,
  KeyboardAvoidingView,
  ActivityIndicator,
  StatusBar,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {
  GroupStackParamList,
  MessagesStackParamList,
} from '../../types/navigation';
import {useKeyboardAvoidance} from '../../hooks/useKeyboardAvoidance';

// Support both navigation contexts (from Group stack or Messages stack)
type DirectMessageParamList = GroupStackParamList | MessagesStackParamList;
import {getAuth} from '@react-native-firebase/auth';
import {useAppSelector} from '../../store';
import {
  selectMessagesByThread,
  selectDirectMessagesStatus,
} from '../../store/slices/directMessagesSlice';
import {DirectMessage} from '../../types';
import MessageBubble from '../../components/chat/MessageBubble';
import MessageInput from '../../components/chat/MessageInput';
import ReactionPicker from '../../components/chat/ReactionPicker';
import ImageViewer from '../../components/chat/ImageViewer';
import ReportContentModal from '../../components/moderation/ReportContentModal';
import {useMuteThread} from './directMessage/useMuteThread';
import {useThreadInit} from './directMessage/useThreadInit';
import {useLiveMessages} from './directMessage/useLiveMessages';
import {useMessageSender} from './directMessage/useMessageSender';
import {useEarlierMessages} from './directMessage/useEarlierMessages';
import {useMessageActions} from './directMessage/useMessageActions';
import {
  canDeleteSelected,
  canReportSelected,
  startsAtTop,
} from './directMessage/directMessageRules';
import {EmptyConversation} from './directMessage/EmptyConversation';
import {renderMuteHeaderButton} from './directMessage/MuteHeaderButton';
import {styles} from './directMessage/styles';

type DirectMessageScreenRouteProp = RouteProp<
  DirectMessageParamList,
  'DirectMessage'
>;
type DirectMessageScreenNavigationProp = StackNavigationProp<
  DirectMessageParamList,
  'DirectMessage'
>;

const DirectMessageScreen: React.FC = () => {
  const keyboardAvoidance = useKeyboardAvoidance(88);
  const route = useRoute<DirectMessageScreenRouteProp>();
  const navigation = useNavigation<DirectMessageScreenNavigationProp>();
  const {threadId: initialThreadId, otherUserId, otherUserName} = route.params;
  const flatListRef = useRef<FlatList>(null);
  const messageInputRef = useRef<any>(null);
  const [actualThreadId, setActualThreadId] = useState<string>(initialThreadId);

  const messages = useAppSelector(state =>
    selectMessagesByThread(state, actualThreadId),
  );
  const status = useAppSelector(selectDirectMessagesStatus);

  const currentUser = getAuth().currentUser;

  const {isMuted, handleToggleMute} = useMuteThread(
    currentUser,
    actualThreadId,
  );
  const initialLoadComplete = useThreadInit({
    initialThreadId,
    otherUserId,
    currentUser,
    navigation,
    setActualThreadId,
  });
  useLiveMessages(currentUser, actualThreadId, initialLoadComplete);
  const {
    messageText,
    setMessageText,
    replyingTo,
    setReplyingTo,
    handleSendMessage,
  } = useMessageSender(currentUser, actualThreadId, flatListRef);
  const {loadingEarlier, loadEarlierMessages} = useEarlierMessages(
    actualThreadId,
    messages,
  );
  const actions = useMessageActions({
    threadId: actualThreadId,
    setReplyingTo,
    messageInputRef,
  });
  const {selectedMessage, selectedImage, messageToReport} = actions;

  // Set navigation title and mute button
  useEffect(() => {
    navigation.setOptions({
      title: otherUserName,
      headerRight: () => renderMuteHeaderButton(isMuted, handleToggleMute),
    });
  }, [navigation, otherUserName, isMuted, handleToggleMute]);

  // Render message bubble
  const renderMessageBubble = ({item}: {item: DirectMessage}) => {
    const isCurrentUser = item.senderId === currentUser?.uid;

    return (
      <MessageBubble
        message={item}
        isCurrentUser={isCurrentUser}
        selectedMessageId={selectedMessage}
        showMentions={false}
        showReadReceipts={true}
        onLongPress={actions.handleMessageLongPress}
        onImagePress={actions.handleImagePress}
      />
    );
  };

  if (status === 'loading' && messages.length === 0) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color="#2196F3" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={UNDER_HEADER_EDGES}
      style={styles.container}
      testID="direct-message-screen">
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView style={styles.flex} {...keyboardAvoidance}>
        <FlatList
          testID="dm-message-list"
          ref={flatListRef}
          data={messages}
          renderItem={renderMessageBubble}
          keyExtractor={item => item.id}
          contentContainerStyle={styles.listContent}
          inverted={false}
          onScrollBeginDrag={({nativeEvent}) => {
            // Load earlier messages when user scrolls to top
            if (startsAtTop(nativeEvent.contentOffset.y) && !loadingEarlier) {
              loadEarlierMessages();
            }
          }}
          ListHeaderComponent={
            loadingEarlier ? (
              <View style={styles.loadingEarlier}>
                <ActivityIndicator size="small" color="#2196F3" />
              </View>
            ) : undefined
          }
          ListEmptyComponent={
            <EmptyConversation otherUserName={otherUserName} />
          }
        />

        <MessageInput
          value={messageText}
          onChangeText={setMessageText}
          onSend={handleSendMessage}
          onAttach={() =>
            navigation.navigate('ChatMediaPicker', {
              context: 'dm',
              threadId: actualThreadId,
              otherUserId,
              otherUserName,
            })
          }
          replyingTo={replyingTo}
          onCancelReply={() => setReplyingTo(null)}
          placeholder="Type a message..."
          showAttachButton={true}
          inputRef={messageInputRef}
        />
      </KeyboardAvoidingView>

      <ReactionPicker
        visible={!!selectedMessage}
        fadeAnim={actions.fadeAnim}
        onReactionSelect={reaction =>
          selectedMessage &&
          actions.handleAddReaction(selectedMessage, reaction)
        }
        onReply={() => {
          const message = messages.find(m => m.id === selectedMessage);
          if (message) {
            actions.handleReplyToMessage(message);
          }
        }}
        onReport={() => {
          const message = messages.find(m => m.id === selectedMessage);
          if (message && message.senderId !== currentUser?.uid) {
            actions.handleReportMessage(message);
          }
        }}
        onDelete={() =>
          selectedMessage && actions.handleDeleteMessage(selectedMessage)
        }
        onClose={actions.closeReactionPicker}
        canDelete={canDeleteSelected(
          messages,
          selectedMessage,
          currentUser?.uid,
        )}
        canReport={canReportSelected(
          messages,
          selectedMessage,
          currentUser?.uid,
        )}
      />

      <ImageViewer
        visible={!!selectedImage}
        imageUri={selectedImage}
        onClose={actions.closeImageViewer}
      />

      <ReportContentModal
        visible={actions.reportModalVisible}
        onClose={actions.closeReportModal}
        contentType="message"
        contentId={messageToReport?.id || ''}
        contentSnapshot={messageToReport?.text || ''}
        reportedUserId={messageToReport?.senderId || ''}
        reportedUserName={messageToReport?.senderName || ''}
        groupId="" // Direct messages don't have a groupId
      />
    </SafeAreaView>
  );
};

export default DirectMessageScreen;
