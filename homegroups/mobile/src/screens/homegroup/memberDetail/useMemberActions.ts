import {useState} from 'react';
import {Alert} from 'react-native';
import {GroupModel} from '../../../models/GroupModel';
import {
  DirectMessageModel,
  generateThreadId,
} from '../../../models/DirectMessageModel';
import {useAppDispatch} from '../../../store';
import {fetchGroupMembers} from '../../../store/slices/membersSlice';
import type {GroupMemberEntity} from '../../../store/slices/membersSlice';
import {logger} from '../../../utils/logger';

type Navigation = {
  navigate: (screen: 'DirectMessage', params: DirectMessageParams) => void;
  goBack: () => void;
};

type DirectMessageParams = {
  threadId: string;
  otherUserId: string;
  otherUserName: string;
  otherUserPhotoURL?: string;
};

type Args = {
  groupId: string;
  memberId: string;
  member: GroupMemberEntity | undefined;
  currentUser: {uid: string} | null | undefined;
  navigation: Navigation;
};

/**
 * Message, Make Admin, Remove Admin Status and Remove from Group. They share
 * one busy flag, so every action button shows the spinner while any runs.
 */
export function useMemberActions(args: Args) {
  const {groupId, memberId, member, currentUser, navigation} = args;
  const dispatch = useAppDispatch();
  const [processingAction, setProcessingAction] = useState(false);

  /** Runs an admin-role change, then refreshes the members. */
  const changeAdmin = async (
    change: (gid: string, mid: string) => Promise<void>,
    success: string,
    logContext: string,
    failure: string,
  ) => {
    if (!member || !groupId || !memberId) return;

    try {
      setProcessingAction(true);
      await change(groupId, memberId);
      Alert.alert('Success', success);
      // Refresh members to update the Redux store
      await dispatch(fetchGroupMembers(groupId)).unwrap();
    } catch (error) {
      logger.error(logContext, error);
      Alert.alert('Error', failure);
    } finally {
      setProcessingAction(false);
    }
  };

  const handleMakeAdmin = () =>
    changeAdmin(
      (g, m) => GroupModel.makeAdmin(g, m),
      `${member?.name} is now an admin of this group`,
      'Error making member admin',
      'Failed to make member an admin',
    );

  const handleRemoveAdmin = () =>
    changeAdmin(
      (g, m) => GroupModel.removeAdmin(g, m),
      `${member?.name} is no longer an admin of this group`,
      'Error removing admin status',
      'Failed to remove admin status',
    );

  const handleStartDirectMessage = async () => {
    if (!member || !currentUser) return;

    // Use member.userId (the actual Firebase UID) instead of memberId (the document ID)
    const targetUserId = member.userId;

    if (!targetUserId) {
      Alert.alert('Error', 'Unable to message this user.');
      return;
    }

    try {
      setProcessingAction(true);

      const canMessage = await DirectMessageModel.checkCanMessage(
        currentUser.uid,
        targetUserId,
      );

      if (!canMessage.canMessage) {
        Alert.alert(
          'Cannot Message',
          canMessage.reason || 'Unable to message this user',
        );
        setProcessingAction(false);
        return;
      }

      navigation.navigate('DirectMessage', {
        threadId: generateThreadId(currentUser.uid, targetUserId),
        otherUserId: targetUserId,
        otherUserName: member.name,
        otherUserPhotoURL: member.photoUrl || undefined,
      });
    } catch (error) {
      logger.error('Error starting direct message', error);
      Alert.alert('Error', 'Failed to start conversation. Please try again.');
    } finally {
      setProcessingAction(false);
    }
  };

  const removeMember = async (name: string) => {
    try {
      setProcessingAction(true);
      await GroupModel.removeMember(groupId, memberId);
      Alert.alert('Success', `${name} has been removed from the group`);
      // Refresh members to update the Redux store
      await dispatch(fetchGroupMembers(groupId)).unwrap();
      navigation.goBack();
    } catch (error) {
      logger.error('Error removing member', error);
      Alert.alert('Error', 'Failed to remove member from the group');
      // Cleared only on failure: on success the screen is leaving.
      setProcessingAction(false);
    }
  };

  const handleRemoveMember = async () => {
    if (!member || !groupId || !memberId) return;

    const {name} = member;
    Alert.alert(
      'Remove Member',
      `Are you sure you want to remove ${name} from this group?`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => removeMember(name),
        },
      ],
    );
  };

  return {
    processingAction,
    handleMakeAdmin,
    handleRemoveAdmin,
    handleStartDirectMessage,
    handleRemoveMember,
  };
}
