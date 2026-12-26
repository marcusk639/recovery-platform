import {useEffect, useLayoutEffect} from 'react';
import {useNavigation, useRoute} from '@react-navigation/native';
import {getAuth} from '@react-native-firebase/auth';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  loadStepProgress,
  loadStepNotes,
  selectCurrentStep,
  selectCompletedSteps,
  selectStepProgress,
  selectStepWorkLoading,
  selectStepNote,
} from '../../../store/slices/stepWorkSlice';

/**
 * Whose step work the screen shows, loaded on mount, plus the store state it
 * renders. A userId param means a sponsor viewing a sponsee, read-only.
 */
export function useStepTrackerData() {
  const route = useRoute();
  const navigation = useNavigation();
  const dispatch = useAppDispatch();

  // Support sponsor read-only view: if userId param is provided, it's a sponsee view.
  // Works for both ProfileStackParamList (StepTracker) and GroupStackParamList (SponseeStepProgress).
  const params = (route.params ?? {}) as {userId?: string; sponseeName?: string};
  const viewUserId = params.userId;
  const sponseeName = params.sponseeName;
  const isReadOnly = !!viewUserId;

  const currentUser = getAuth().currentUser;
  const targetUserId = viewUserId ?? currentUser?.uid;

  const currentStep = useAppSelector(selectCurrentStep);
  const completedSteps = useAppSelector(selectCompletedSteps);
  const progress = useAppSelector(selectStepProgress);
  const loading = useAppSelector(selectStepWorkLoading);
  const currentStepNote = useAppSelector(selectStepNote(currentStep));

  // Set navigation title for sponsor view
  useLayoutEffect(() => {
    if (isReadOnly && sponseeName) {
      navigation.setOptions({title: `${sponseeName}'s Step Work`});
    }
  }, [navigation, isReadOnly, sponseeName]);

  // Load data on mount
  useEffect(() => {
    if (targetUserId) {
      dispatch(loadStepProgress(targetUserId));
      dispatch(loadStepNotes(targetUserId));
    }
  }, [dispatch, targetUserId]);

  return {
    isReadOnly,
    currentStep,
    completedSteps,
    progress,
    loading,
    currentStepNote,
  };
}
