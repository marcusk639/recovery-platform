import React, {useCallback, useRef, useState} from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {
  RouteProp,
  useFocusEffect,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import {getAuth} from '@react-native-firebase/auth';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {GroupStackParamList} from '../../types/navigation';
import type {ChatMessage} from '../../models/ChatModel';
import {useAppDispatch, useAppSelector} from '../../store';
import {
  markChatAsRead,
  selectChatError,
  selectChatStatus,
  selectMessagesByGroup,
} from '../../store/slices/chatSlice';
import {selectMembersByGroupId} from '../../store/slices/membersSlice';
import {selectIsGroupMember} from '../../store/slices/groupsSlice';
import ReportContentModal from '../../components/moderation/ReportContentModal';
import {useTypingIndicator} from './groupChat/useTypingIndicator';
import {useGroupChatAccess} from './groupChat/useGroupChatAccess';
import {useLiveMessages} from './groupChat/useLiveMessages';
import {
  useGroupChatHeader,
  useStartDirectMessage,
} from './groupChat/useChatNavigation';
import {useMessageComposer} from './groupChat/useMessageComposer';
import {useMessageActions} from './groupChat/useMessageActions';
import {useEarlierMessages} from './groupChat/useEarlierMessages';
import {MessageList} from './groupChat/MessageList';
import {MessageBubble} from './groupChat/MessageBubble';
import {MessageComposer, TypingIndicator} from './groupChat/MessageComposer';
import {ReactionPicker} from './groupChat/ReactionPicker';
import {ImageViewer} from './groupChat/ImageViewer';
import {shared} from './groupChat/styles';
import {useKeyboardAvoidance} from '../../hooks/useKeyboardAvoidance';

type GroupChatScreenRouteProp = RouteProp<GroupStackParamList, 'GroupChat'>;
type GroupChatScreenNavigationProp = StackNavigationProp<GroupStackParamList>;

const GroupChatScreen: React.FC = () => {
  const keyboardAvoidance = useKeyboardAvoidance(88);
  const route = useRoute<GroupChatScreenRouteProp>();
  const navigation = useNavigation<GroupChatScreenNavigationProp>();
  const {groupId, groupName} = route.params;
  const flatListRef = useRef<FlatList>(null);

  const dispatch = useAppDispatch();
  const messages = useAppSelector(state =>
    selectMessagesByGroup(state, groupId),
  );
  const status = useAppSelector(selectChatStatus);
  const error = useAppSelector(selectChatError);
  const members = useAppSelector(state =>
    selectMembersByGroupId(state, groupId),
  );
  const isMember = useAppSelector(state => selectIsGroupMember(state, groupId));
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const currentUser = getAuth().currentUser;

  useFocusEffect(
    useCallback(() => {
      dispatch(markChatAsRead({groupId}));
    }, [groupId, dispatch]),
  );
  const typing = useTypingIndicator(groupId, currentUser);
  useGroupChatAccess(groupId, isMember, currentUser, () => navigation.goBack());
  useLiveMessages(groupId, status, currentUser);
  useGroupChatHeader(navigation, groupId, groupName);

  const composer = useMessageComposer({
    groupId,
    members,
    currentUser,
    typing,
    scrollToEnd: () => flatListRef.current?.scrollToEnd({animated: true}),
  });
  const actions = useMessageActions({
    groupId,
    messages,
    currentUid: currentUser?.uid,
    onReply: composer.startReply,
  });
  const earlier = useEarlierMessages(groupId, messages);
  const startDirectMessage = useStartDirectMessage(
    navigation,
    members,
    currentUser,
  );

  const renderMessageBubble = ({item}: {item: ChatMessage}) => (
    <MessageBubble
      item={item}
      currentUid={getAuth().currentUser?.uid}
      members={members}
      isSelected={actions.selectedMessage === item.id}
      onLongPress={actions.openPicker}
      onStartDirectMessage={startDirectMessage}
      onImagePress={setSelectedImage}
    />
  );

  if (!isMember) {
    return (
      <SafeAreaView
        edges={UNDER_HEADER_EDGES}
        style={styles.safeArea}
        testID={`group-chat-screen-${groupId}`}>
        <StatusBar barStyle="dark-content" />
        <View style={shared.loadingContainer}>
          <Icon name="lock" size={48} color="#9E9E9E" />
          <Text style={shared.loadingText}>Access Restricted</Text>
          <Text style={shared.emptySubtext}>
            You must be a member of this group to access the chat.
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={UNDER_HEADER_EDGES}
      style={styles.safeArea}
      testID={`group-chat-screen-${groupId}`}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView style={styles.container} {...keyboardAvoidance}>
        <MessageList
          listRef={flatListRef}
          messages={messages}
          isLoading={status === 'loading'}
          loadingEarlier={earlier.loadingEarlier}
          onLoadEarlier={earlier.loadEarlierMessages}
          renderItem={renderMessageBubble}
        />
        <TypingIndicator names={typing.otherTypers} />
        <MessageComposer
          inputRef={composer.inputRef}
          inputHeight={composer.inputHeight}
          messageText={composer.messageText}
          replyingTo={composer.replyingTo}
          onChangeText={composer.handleTyping}
          onFocus={composer.handleInputFocus}
          onBlur={composer.handleInputBlur}
          onSend={composer.handleSendMessage}
          onCancelReply={composer.cancelReply}
          onAttach={() =>
            navigation.navigate('ChatMediaPicker', {context: 'group', groupId})
          }
        />
      </KeyboardAvoidingView>

      <ReactionPicker
        messageId={actions.selectedMessage}
        opacity={actions.fadeAnim}
        onReact={actions.handleAddReaction}
        onReply={actions.replyToSelected}
        onReport={actions.reportSelected}
        onDelete={actions.deleteSelected}
        onDismiss={actions.dismissPicker}
      />
      <ImageViewer
        imageUrl={selectedImage}
        onClose={() => setSelectedImage(null)}
      />

      {error && (
        <View style={styles.errorContainer} testID="chat-error-banner">
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <ReportContentModal
        visible={actions.report.visible}
        onClose={actions.report.close}
        contentType="message"
        contentId={actions.report.message?.id}
        contentSnapshot={actions.report.message?.text}
        reportedUserId={actions.report.message?.senderId || ''}
        reportedUserName={actions.report.message?.senderName || ''}
        groupId={groupId}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  errorContainer: {
    position: 'absolute',
    top: 80,
    left: 20,
    right: 20,
    backgroundColor: 'rgba(244, 67, 54, 0.9)',
    padding: 10,
    borderRadius: 6,
    alignItems: 'center',
  },
  errorText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '500',
  },
});

export default GroupChatScreen;
