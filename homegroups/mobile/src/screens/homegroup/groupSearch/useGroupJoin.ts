import {useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import type {HomeGroup} from '../../../types';
import {useAppDispatch} from '../../../store';
import {fetchUserData} from '../../../store/slices/authSlice';
import {joinGroup} from '../../../store/slices/groupsSlice';
import {logger} from '../../../utils/logger';

export type GroupJoin = {
  /** Id of the group whose join is in flight. */
  joining: string | null;
  pendingJoinGroup: HomeGroup | null;
  showAuthModal: boolean;
  handleJoinGroup: (group: HomeGroup) => Promise<void>;
  handleAuthSuccess: () => void;
  closeAuthModal: () => void;
};

/**
 * Joins a group, sending a signed-out user through the auth modal first and
 * finishing the join once they sign up.
 */
export function useGroupJoin(viewGroup: (group: HomeGroup) => void): GroupJoin {
  const dispatch = useAppDispatch();
  const [joining, setJoining] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pendingJoinGroup, setPendingJoinGroup] = useState<HomeGroup | null>(
    null,
  );

  const completeJoinGroup = async (group: HomeGroup) => {
    if (!group.id) {
      return;
    }
    try {
      setJoining(group.id);

      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        return;
      }

      await dispatch(joinGroup(group.id)).unwrap();
      await dispatch(fetchUserData(currentUser.uid)).unwrap();

      Alert.alert('Success', `You've joined ${group.name}!`, [
        {text: 'View Group', onPress: () => viewGroup(group)},
        {text: 'Stay Here', style: 'cancel'},
      ]);
    } catch (error) {
      logger.error('Joining a group', error);
      Alert.alert(
        'Error',
        (error as {message?: string}).message ||
          'Failed to join group. Please try again.',
      );
    } finally {
      setJoining(null);
    }
  };

  const handleJoinGroup = async (group: HomeGroup) => {
    if (!group.id) {
      return;
    }
    if (!getAuth().currentUser) {
      // Remember the group and ask the user to sign up first.
      setPendingJoinGroup(group);
      setShowAuthModal(true);
      return;
    }
    await completeJoinGroup(group);
  };

  const handleAuthSuccess = () => {
    setShowAuthModal(false);
    if (pendingJoinGroup) {
      completeJoinGroup(pendingJoinGroup);
      setPendingJoinGroup(null);
    }
  };

  const closeAuthModal = () => {
    setShowAuthModal(false);
    setPendingJoinGroup(null);
  };

  return {
    joining,
    pendingJoinGroup,
    showAuthModal,
    handleJoinGroup,
    handleAuthSuccess,
    closeAuthModal,
  };
}
