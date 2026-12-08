import React, {useEffect} from 'react';
import {Alert, StyleSheet, TouchableOpacity} from 'react-native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import {
  DirectMessageModel,
  generateThreadId,
} from '../../../models/DirectMessageModel';
import type {GroupStackParamList} from '../../../types/navigation';
import {logger} from '../../../utils/logger';

type Navigation = StackNavigationProp<GroupStackParamList>;
type Member = {id: string; photoUrl?: string | null};

/** Titles the screen and adds the header button that opens chat info. */
export function useGroupChatHeader(
  navigation: Navigation,
  groupId: string,
  groupName: string,
) {
  useEffect(() => {
    const openInfo = () =>
      navigation.navigate('GroupChatInfo', {groupId, groupName});
    navigation.setOptions({
      title: groupName,
      headerRight: () => (
        <TouchableOpacity style={styles.headerButton} onPress={openInfo}>
          <Icon name="information-outline" size={24} color="#2196F3" />
        </TouchableOpacity>
      ),
    });
  }, [navigation, groupName]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Opens a direct message with a message's sender, if they can be messaged. */
export function useStartDirectMessage(
  navigation: Navigation,
  members: Member[],
  currentUser: FirebaseAuthTypes.User | null,
) {
  return async (senderId: string, senderName: string) => {
    if (!currentUser || senderId === currentUser.uid) {
      return;
    }
    try {
      const canMessage = await DirectMessageModel.checkCanMessage(
        currentUser.uid,
        senderId,
      );
      if (!canMessage.canMessage) {
        Alert.alert(
          'Cannot Message',
          canMessage.reason || 'Unable to message this user',
        );
        return;
      }
      const senderMember = members.find(m => m.id === senderId);
      navigation.navigate('DirectMessage', {
        threadId: generateThreadId(currentUser.uid, senderId),
        otherUserId: senderId,
        otherUserName: senderName,
        otherUserPhotoURL: senderMember?.photoUrl || undefined,
      });
    } catch (error) {
      logger.error('Starting a direct message from chat', error);
      Alert.alert('Error', 'Failed to start conversation. Please try again.');
    }
  };
}

const styles = StyleSheet.create({
  headerButton: {
    padding: 8,
    marginRight: 8,
  },
});
