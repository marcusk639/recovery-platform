/**
 * Save Draft: sends the form to the saveMeetingMinutes callable, then
 * confirms and opens the minutes, or shows the error. `handleSave` is
 * rebuilt each render from that render's form values.
 */
import {useState} from 'react';
import {Alert} from 'react-native';
import type {StackNavigationProp} from '@react-navigation/stack';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import type {GroupStackParamList} from '../../../types/navigation';
import {
  buildMinutesPayload,
  type MinutesFormValues,
} from './editMeetingMinutesRules';

interface SaveMinutesArgs {
  navigation: StackNavigationProp<GroupStackParamList>;
  groupId: string;
  groupName: string;
  businessMeetingId: string;
  meetingDate: number;
  values: MinutesFormValues;
}

export function useSaveMinutes({
  navigation,
  groupId,
  groupName,
  businessMeetingId,
  meetingDate,
  values,
}: SaveMinutesArgs) {
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      const saveFn = httpsCallable(getFunctions(), 'saveMeetingMinutes');

      await saveFn({
        businessMeetingId,
        groupId,
        minutes: buildMinutesPayload(values),
      });

      Alert.alert('Draft Saved', 'Meeting minutes saved as draft.', [
        {
          text: 'OK',
          onPress: () =>
            navigation.navigate('MeetingMinutes', {
              groupId,
              groupName,
              businessMeetingId,
              meetingDate,
            }),
        },
      ]);
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to save minutes.');
    } finally {
      setSaving(false);
    }
  };

  return {saving, handleSave};
}
