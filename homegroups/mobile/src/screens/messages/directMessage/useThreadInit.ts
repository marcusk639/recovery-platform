import {useEffect, useRef, useState} from 'react';
import {Alert} from 'react-native';
import type {User} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {
  initializeThread,
  fetchRecentMessages,
} from '../../../store/slices/directMessagesSlice';
import {logger} from '../../../utils/logger';

/**
 * Resolves the thread once on mount (initializeThread creates it if needed),
 * hands its id to `setActualThreadId` and fetches its recent messages.
 * Signed out or on failure: alert and go back. Returns whether the initial
 * load completed.
 */
export function useThreadInit({
  initialThreadId,
  otherUserId,
  currentUser,
  navigation,
  setActualThreadId,
}: {
  initialThreadId: string;
  otherUserId: string;
  currentUser: User | null;
  navigation: {goBack: () => void};
  setActualThreadId: (threadId: string) => void;
}) {
  const dispatch = useAppDispatch();
  const initializationAttempted = useRef(false);
  const [initialLoadComplete, setInitialLoadComplete] = useState(false);

  useEffect(() => {
    if (initializationAttempted.current) return;
    initializationAttempted.current = true;

    const initThread = async () => {
      try {
        if (!currentUser) {
          Alert.alert('Error', 'You must be logged in');
          navigation.goBack();
          return;
        }

        // Ensure thread exists (initializeThread will create if needed or return existing)
        const threadIdFromInit = await dispatch(
          initializeThread({
            userId1: currentUser.uid,
            userId2: otherUserId,
          }),
        ).unwrap();

        // Update the actual thread ID
        setActualThreadId(threadIdFromInit);

        // Use the actual thread ID
        await dispatch(fetchRecentMessages(threadIdFromInit)).unwrap();
        setInitialLoadComplete(true);
      } catch (err: any) {
        logger.error('Error initializing thread', err);
        Alert.alert('Error', err.message || 'Failed to load conversation');
        navigation.goBack();
      }
    };

    initThread();
  }, [
    initialThreadId,
    otherUserId,
    currentUser,
    dispatch,
    navigation,
    setActualThreadId,
  ]);

  return initialLoadComplete;
}
