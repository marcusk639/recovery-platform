import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  completeStep,
  loadStepProgress,
  updateCurrentStep,
} from '../../../store/slices/stepWorkSlice';
import type {StepProgressDocument} from '../../../types/schema';

/** Begin Step Work and Mark Step N Complete (after a confirm alert). */
export function useStepActions(
  currentStep: number,
  progress: StepProgressDocument | null,
  isReadOnly: boolean,
) {
  const dispatch = useAppDispatch();
  const [completingStep, setCompletingStep] = useState(false);

  const handleCompleteStep = async () => {
    if (isReadOnly) {
      return;
    }
    Alert.alert(
      `Complete Step ${currentStep}?`,
      'This will mark this step as complete and move you to the next step.',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Complete',
          style: 'default',
          onPress: async () => {
            setCompletingStep(true);
            try {
              await dispatch(
                completeStep({
                  step: currentStep,
                  startedAt: progress?.startedAt ?? null,
                }),
              ).unwrap();
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Failed to complete step.');
            } finally {
              setCompletingStep(false);
            }
          },
        },
      ],
    );
  };

  const handleStartStepWork = async () => {
    if (isReadOnly) {
      return;
    }
    try {
      await dispatch(updateCurrentStep(1)).unwrap();
      dispatch(loadStepProgress(undefined));
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to start step work.');
    }
  };

  return {completingStep, handleCompleteStep, handleStartStepWork};
}
