import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {updateMinutes} from '../../../store/slices/businessMeetingsSlice';

/** State and save for the free-text minutes modal. */
export function useMinutesEditor(meetingId: string) {
  const dispatch = useAppDispatch();
  const [visible, setVisible] = useState(false);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);

  const open = (minutes: string | undefined) => {
    setText(minutes || '');
    setVisible(true);
  };

  const close = () => setVisible(false);

  const save = async () => {
    setSaving(true);
    try {
      await dispatch(updateMinutes({meetingId, minutes: text})).unwrap();
      setVisible(false);
      Alert.alert('Success', 'Minutes saved successfully');
    } catch {
      Alert.alert('Error', 'Failed to save minutes');
    } finally {
      setSaving(false);
    }
  };

  return {visible, text, setText, saving, open, close, save};
}

export type MinutesEditor = ReturnType<typeof useMinutesEditor>;
