import {useState} from 'react';
import {Alert} from 'react-native';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {joinGroup, leaveGroup} from '../../../store/slices/groupsSlice';
import {fetchUserData} from '../../../store/slices/authSlice';
import {GroupModel} from '../../../models/GroupModel';
import {logger} from '../../../utils/logger';

type Options = {
  groupId: string;
  groupName: string;
  currentUser: FirebaseAuthTypes.User | null;
  hasPendingRequest: boolean;
  reload: () => void | Promise<void>;
  onLeft: () => void;
};

const ESCALATION_MESSAGES: Record<string, [string, string]> = {
  instant: [
    'Admin Access Granted!',
    'The previous admins were inactive, so you have been granted immediate admin access.',
  ],
  timed: [
    'Request Submitted',
    'Your request has been submitted. Since current admins appear inactive, your request will auto-approve in 7 days if no response.',
  ],
};
const DEFAULT_ESCALATION: [string, string] = [
  'Request Submitted',
  'Your admin request has been submitted. Current admins will be notified.',
];

const errorMessage = (error: unknown, fallback: string) =>
  (error as {message?: string})?.message || fallback;

export function useMembershipActions(options: Options) {
  const {groupId, groupName, currentUser, hasPendingRequest, reload, onLeft} =
    options;
  const dispatch = useAppDispatch();
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [requesting, setRequesting] = useState(false);

  const join = async () => {
    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to join a group.');
      return;
    }
    try {
      setJoining(true);
      await dispatch(joinGroup(groupId)).unwrap();
      await dispatch(fetchUserData(currentUser.uid)).unwrap();
      await reload();
      Alert.alert('Success', `You've joined ${groupName}!`);
    } catch (error: unknown) {
      logger.error('Joining group', error);
      Alert.alert(
        'Error',
        errorMessage(error, 'Failed to join group. Please try again.'),
      );
    } finally {
      setJoining(false);
    }
  };

  const confirmLeave = async () => {
    try {
      setLeaving(true);
      await dispatch(leaveGroup(groupId)).unwrap();
      onLeft();
      Alert.alert('Success', `You've left ${groupName}`);
    } catch (error) {
      logger.error('Leaving group', error);
      Alert.alert('Error', 'Failed to leave group. Please try again later.');
    } finally {
      setLeaving(false);
    }
  };

  const leave = () =>
    Alert.alert('Leave Group', 'Are you sure you want to leave this group?', [
      {text: 'Cancel', style: 'cancel'},
      {text: 'Leave', style: 'destructive', onPress: confirmLeave},
    ]);

  const submitAdminRequest = async () => {
    try {
      setRequesting(true);
      const result = await GroupModel.requestAdminAccess(
        groupId,
        'Requesting admin access to help manage this group.',
      );
      const [title, body] =
        ESCALATION_MESSAGES[result?.escalationLevel ?? ''] ??
        DEFAULT_ESCALATION;
      Alert.alert(title, body);
      reload();
    } catch (error: unknown) {
      Alert.alert(
        'Error',
        errorMessage(error, 'Failed to submit admin request.'),
      );
    } finally {
      setRequesting(false);
    }
  };

  const requestAdmin = () => {
    if (!currentUser) {
      Alert.alert(
        'Sign In Required',
        'Please sign in to request admin access.',
      );
      return;
    }
    if (hasPendingRequest) {
      Alert.alert(
        'Request Pending',
        'You already have a pending admin request for this group.',
      );
      return;
    }
    Alert.alert(
      'Request Admin Access',
      'Would you like to request admin access to help manage this group? Current admins will be notified and can approve or deny your request.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Request Access', onPress: submitAdminRequest},
      ],
    );
  };

  return {join, leave, requestAdmin, joining, leaving, requesting};
}
