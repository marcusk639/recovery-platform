import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {updateSobrietyDate} from '../../../store/slices/authSlice';
import {errorMessage} from './profileRules';

type Source = {
  user: unknown;
  userData: {sobrietyStartDate: string | null} | null;
  authStatus: string;
};

const toDate = (iso: string | null | undefined) =>
  iso ? new Date(iso) : undefined;

/**
 * The sobriety date picker: opens on the stored date (or today), saves or
 * clears the date, and closes the editor once Redux accepts the change.
 */
export function useSobrietyDatePicker(
  {user, userData, authStatus}: Source,
  closeEditor: () => void,
) {
  const dispatch = useAppDispatch();
  const [isDatePickerVisible, setDatePickerVisibility] = useState(false);
  const [tempSobrietyDate, setTempSobrietyDate] = useState<Date | undefined>(
    toDate(userData?.sobrietyStartDate),
  );

  useEffect(() => {
    if (userData) {
      setTempSobrietyDate(toDate(userData.sobrietyStartDate));
    }
  }, [user, userData, authStatus]);

  const showDatePicker = () => {
    setDatePickerVisibility(true);
    setTempSobrietyDate(toDate(userData?.sobrietyStartDate) ?? new Date());
  };

  const hideDatePicker = () => {
    setDatePickerVisibility(false);
  };

  const save = (date: Date | null, fallback: string) => {
    dispatch(updateSobrietyDate({date}))
      .unwrap()
      .then(() => {
        closeEditor();
      })
      .catch(error => {
        Alert.alert('Error', errorMessage(error, fallback));
      });
  };

  const confirmDate = (date: Date) => {
    save(date, 'Failed to update date.');
    hideDatePicker();
  };

  const clearSobrietyDate = () => save(null, 'Failed to clear date.');

  return {
    isDatePickerVisible,
    tempSobrietyDate,
    showDatePicker,
    hideDatePicker,
    confirmDate,
    clearSobrietyDate,
  };
}
