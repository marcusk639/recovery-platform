import {useCallback, useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  updateDisplayName,
  updateSobrietyDate,
  updateUserPhoneNumber,
} from '../../../store/slices/authSlice';
import {logger} from '../../../utils/logger';
import {
  ProfileSource,
  errorMessage,
  personalValuesFrom,
  recoveryDateToSave,
  toDateOnly,
} from './profileManagementRules';

/**
 * Drafts and saves for display name, phone number and recovery date. Cancel
 * only hides an editor: the draft survives until the next sync.
 */
export function usePersonalInfoForm() {
  const dispatch = useAppDispatch();

  const [editingName, setEditingName] = useState<boolean>(false);
  const [editingRecoveryDate, setEditingRecoveryDate] =
    useState<boolean>(false);
  const [showDatePicker, setShowDatePicker] = useState<boolean>(false);
  const [editingPhoneNumber, setEditingPhoneNumber] = useState<boolean>(false);

  const [displayName, setDisplayName] = useState<string>('');
  const [useInitialOnly, setUseInitialOnly] = useState<boolean>(false);
  const [recoveryDate, setRecoveryDate] = useState<string>('');
  const [phoneNumber, setPhoneNumber] = useState<string>('');

  const syncFrom = useCallback(
    (userData: ProfileSource, authPhoneNumber?: string | null) => {
      const values = personalValuesFrom(userData, authPhoneNumber);
      setDisplayName(values.displayName);
      setPhoneNumber(values.phoneNumber);
      // Only ever turned on: a later "Sam" leaves it on.
      if (values.initialOnly) {
        setUseInitialOnly(true);
      }
      setRecoveryDate(values.recoveryDate);
    },
    [],
  );

  const handleDateSelect = (date: Date | undefined) => {
    setShowDatePicker(false);
    if (date) {
      setRecoveryDate(toDateOnly(date));
    }
  };

  // The initial-only switch is not part of the save.
  const saveDisplayName = async () => {
    if (!displayName.trim()) {
      Alert.alert('Error', 'Display name cannot be empty');
      return;
    }
    try {
      await dispatch(
        updateDisplayName({
          displayName: displayName.trim(),
        }),
      ).unwrap();
      setEditingName(false);
    } catch (error: any) {
      logger.error('Updating display name', error);
      Alert.alert(
        'Error',
        errorMessage(error, 'Failed to update display name. Please try again.'),
      );
    }
  };

  const saveRecoveryDate = async () => {
    try {
      const toSave = recoveryDateToSave(recoveryDate);
      if (!toSave.valid) {
        Alert.alert('Error', 'Invalid date selected.');
        return;
      }
      await dispatch(updateSobrietyDate({date: toSave.date})).unwrap();
      setEditingRecoveryDate(false);
    } catch (error: any) {
      logger.error('Updating recovery date', error);
      Alert.alert(
        'Error',
        errorMessage(
          error,
          'Failed to update recovery date. Please try again.',
        ),
      );
    }
  };

  // Saves the raw draft and leaves the editor open.
  const savePhoneNumber = async () => {
    try {
      await dispatch(updateUserPhoneNumber(phoneNumber)).unwrap();
      Alert.alert('Success', 'Phone number updated successfully');
    } catch (error: any) {
      logger.error('Updating phone number', error);
      Alert.alert(
        'Error',
        errorMessage(error, 'Failed to update phone number. Please try again.'),
      );
    }
  };

  return {
    syncFrom,
    name: {
      editing: editingName,
      toggleEditing: () => setEditingName(!editingName),
      value: displayName,
      setValue: setDisplayName,
      useInitialOnly,
      setUseInitialOnly,
      save: saveDisplayName,
    },
    phone: {
      editing: editingPhoneNumber,
      toggleEditing: () => setEditingPhoneNumber(!editingPhoneNumber),
      value: phoneNumber,
      setValue: setPhoneNumber,
      save: savePhoneNumber,
    },
    recoveryDate: {
      editing: editingRecoveryDate,
      toggleEditing: () => setEditingRecoveryDate(!editingRecoveryDate),
      value: recoveryDate,
      clear: () => setRecoveryDate(''),
      save: saveRecoveryDate,
      showPicker: showDatePicker,
      openPicker: () => setShowDatePicker(true),
      closePicker: () => setShowDatePicker(false),
      handleDateSelect,
    },
  };
}

export type PersonalInfoForm = ReturnType<typeof usePersonalInfoForm>;
