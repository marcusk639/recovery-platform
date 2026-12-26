import {useState, useEffect} from 'react';
import {Platform} from 'react-native';
import {MeetingInstance} from '../../../types';
import {
  formFromInstance,
  InstanceForm,
  withDateOf,
  withTimeOf,
} from './editMeetingInstanceRules';

/**
 * The edit form's values, reset from the instance whenever the store hands a
 * new one, plus the date and time pickers' visibility and change handlers.
 */
export function useInstanceForm(instance: MeetingInstance | undefined) {
  const [form, setForm] = useState<InstanceForm>(() =>
    formFromInstance(instance),
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  // Update form when instance loads
  useEffect(() => {
    if (instance) {
      setForm(formFromInstance(instance));
    }
  }, [instance]);

  const setField = <K extends keyof InstanceForm>(
    key: K,
    value: InstanceForm[K],
  ) => setForm(prev => ({...prev, [key]: value}));

  const handleDateChange = (_event: unknown, selectedDate?: Date) => {
    setShowDatePicker(Platform.OS === 'ios');
    if (selectedDate) {
      setField('scheduledAt', withDateOf(form.scheduledAt, selectedDate));
    }
  };

  const handleTimeChange = (_event: unknown, selectedTime?: Date) => {
    setShowTimePicker(Platform.OS === 'ios');
    if (selectedTime) {
      setField('scheduledAt', withTimeOf(form.scheduledAt, selectedTime));
    }
  };

  return {
    form,
    setField,
    showDatePicker,
    showTimePicker,
    openDatePicker: () => setShowDatePicker(true),
    openTimePicker: () => setShowTimePicker(true),
    handleDateChange,
    handleTimeChange,
  };
}
