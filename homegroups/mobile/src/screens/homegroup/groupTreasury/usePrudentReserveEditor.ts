import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  fetchTreasuryStats,
  updatePrudentReserve,
} from '../../../store/slices/treasurySlice';
import {reserveInputFor, validateReserveInput} from './treasuryRules';

export type PrudentReserveEditor = ReturnType<typeof usePrudentReserveEditor>;

/** State and save flow for the prudent-reserve modal. */
export function usePrudentReserveEditor(
  groupId: string,
  prudentReserve: number | undefined,
) {
  const dispatch = useAppDispatch();
  const [visible, setVisible] = useState(false);
  const [input, setInput] = useState('');
  const [saving, setSaving] = useState(false);

  const open = () => {
    setInput(reserveInputFor(prudentReserve));
    setVisible(true);
  };
  const close = () => setVisible(false);

  const save = async () => {
    const check = validateReserveInput(input);
    if (!check.ok) {
      Alert.alert('Error', check.message);
      return;
    }
    setSaving(true);
    try {
      await dispatch(
        updatePrudentReserve({groupId, amount: check.amount}),
      ).unwrap();
      dispatch(fetchTreasuryStats(groupId));
      setVisible(false);
      Alert.alert('Success', 'Prudent reserve updated');
    } catch (error: any) {
      // The thunk rejects with a plain string, which has no message, so the
      // generic text is what users see.
      Alert.alert('Error', error.message || 'Failed to update prudent reserve');
    } finally {
      setSaving(false);
    }
  };

  return {visible, input, setInput, saving, open, close, save};
}
