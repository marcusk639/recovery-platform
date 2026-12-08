import {useEffect, useRef, useState} from 'react';
import {Alert} from 'react-native';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import {GroupModel} from '../../../models/GroupModel';
import {useAppDispatch} from '../../../store';
import {
  fetchRecentMessages,
  initializeGroupChat,
} from '../../../store/slices/chatSlice';
import {fetchGroupById} from '../../../store/slices/groupsSlice';
import {logger} from '../../../utils/logger';

type Dispatch = ReturnType<typeof useAppDispatch>;

const isConditionError = (err: unknown) =>
  (err as {name?: unknown} | null)?.name === 'ConditionError';

function alertAccessRestricted(goBack: () => void) {
  Alert.alert(
    'Access Restricted',
    'You must be a member of this group to access the chat.',
    [{text: 'OK', onPress: goBack}],
  );
}

async function initializeChat(
  dispatch: Dispatch,
  groupId: string,
  currentUser: FirebaseAuthTypes.User | null,
  setIsAdmin: (isAdmin: boolean) => void,
) {
  try {
    await dispatch(initializeGroupChat(groupId)).unwrap();
    await dispatch(fetchRecentMessages(groupId)).unwrap();
    if (currentUser) {
      setIsAdmin(await GroupModel.isGroupAdmin(groupId, currentUser.uid));
    }
  } catch (err) {
    // A ConditionError means the chat was already initialized, which is fine.
    if (isConditionError(err)) {
      return;
    }
    logger.error('Initializing group chat', err);
    Alert.alert('Error', 'Failed to load chat. Please try again.');
  }
}

/**
 * Loads the group, then initializes the chat once membership is confirmed.
 *
 * Initialization only runs when `isMember` changes after the group load has
 * finished: a user already known to be a member on mount never triggers it.
 * `isAdmin` is computed but not used by the screen.
 */
export function useGroupChatAccess(
  groupId: string,
  isMember: boolean,
  currentUser: FirebaseAuthTypes.User | null,
  goBack: () => void,
) {
  const dispatch = useAppDispatch();
  const initializationAttempted = useRef(false);
  const membershipChecked = useRef(false);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const loadGroupData = async () => {
      try {
        await dispatch(fetchGroupById(groupId)).unwrap();
        membershipChecked.current = true;
      } catch (err) {
        // A ConditionError just means the group was already cached.
        if (!isConditionError(err)) {
          logger.error('Loading group data for chat', err);
        } else {
          membershipChecked.current = true;
        }
      }
    };
    loadGroupData();
  }, [groupId, dispatch]);

  useEffect(() => {
    if (initializationAttempted.current && !membershipChecked.current) {
      initializationAttempted.current = false;
    }
    if (!membershipChecked.current || initializationAttempted.current) {
      return;
    }
    if (!isMember) {
      // Delay so the alert does not show immediately on mount.
      const timer = setTimeout(() => alertAccessRestricted(goBack), 500);
      return () => clearTimeout(timer);
    }
    initializationAttempted.current = true;
    initializeChat(dispatch, groupId, currentUser, setIsAdmin);
    // Only groupId and isMember, to prevent infinite loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, isMember]);

  useEffect(() => {
    initializationAttempted.current = false;
    membershipChecked.current = false;
  }, [groupId]);

  return {isAdmin};
}
