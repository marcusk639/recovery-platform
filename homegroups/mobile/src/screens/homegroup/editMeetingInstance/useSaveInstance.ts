import {useState} from 'react';
import {Alert} from 'react-native';
import {doc, getFirestore, setDoc} from '@react-native-firebase/firestore';
import {useAppDispatch} from '../../../store';
import {updateMeetingInstance} from '../../../store/slices/meetingsSlice';
import {MeetingInstance} from '../../../types';
import {logger} from '../../../utils/logger';
import {
  InstanceForm,
  instanceUpdates,
  stepToSave,
} from './editMeetingInstanceRules';

/**
 * Saves the form to the instance, then (step study only) the step to the
 * meeting template, and goes back on success.
 */
export function useSaveInstance(
  instance: MeetingInstance | undefined,
  instanceId: string,
  form: InstanceForm,
  goBack: () => void,
) {
  const dispatch = useAppDispatch();
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!instance) {
      Alert.alert('Error', 'Meeting instance not found.');
      return;
    }

    setIsSaving(true);
    try {
      await dispatch(
        updateMeetingInstance({
          instanceId,
          updates: instanceUpdates(form),
        }),
      ).unwrap();

      // V3.5: If this is a step-study meeting, persist currentStep to the meeting template
      if (instance.format === 'step_study' && instance.meetingId) {
        const stepNum = stepToSave(form.currentStep);
        if (stepNum !== null) {
          await setDoc(
            doc(getFirestore(), 'meetings', instance.meetingId),
            {currentStep: stepNum},
            {merge: true},
          );
        }
      }

      Alert.alert('Success', 'Meeting instance updated successfully.');
      goBack();
    } catch (error: any) {
      logger.error('Error updating instance', error);
      Alert.alert(
        'Error',
        error.message || 'Failed to update meeting instance.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return {isSaving, handleSave};
}
