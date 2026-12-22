import {useCallback, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {addExternalDonation} from '../../../store/slices/treasurySlice';
import {useAppDispatch} from '../../../store';
import {logger} from '../../../utils/logger';
import {messageOf, parseConfirmedAmount} from './groupDonationRules';

/**
 * The "Did you complete your donation?" step after a payment link: the
 * self-reported amount and anonymity, recorded in the group's treasury.
 */
export function useExternalDonationConfirmation(
  groupId: string,
  onRecorded: (amount: string) => void,
) {
  const dispatch = useAppDispatch();
  const [visible, setVisible] = useState(false);
  const [method, setMethod] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [saving, setSaving] = useState(false);

  const show = useCallback(() => setVisible(true), []);

  /** Remembers the method and amount before the payment app opens. */
  const prepare = (methodLabel: string, presetAmount: string) => {
    setMethod(methodLabel);
    setAmount(presetAmount);
  };

  const skip = () => {
    setVisible(false);
    setAmount('');
    setMethod(null);
    setIsAnonymous(true);
  };

  const confirm = async () => {
    const donationAmount = parseConfirmedAmount(amount);
    if (donationAmount === null) {
      Alert.alert('Invalid Amount', 'Please enter a valid donation amount.');
      return;
    }

    setSaving(true);
    try {
      const currentUser = getAuth().currentUser;
      await dispatch(
        addExternalDonation({
          groupId,
          amount: donationAmount,
          paymentMethod: method || 'External',
          donorName: isAnonymous
            ? undefined
            : currentUser?.displayName || undefined,
          donorId: isAnonymous ? undefined : currentUser?.uid,
          isAnonymous,
        }),
      ).unwrap();
      const recordedAmount = amount;
      skip();
      onRecorded(recordedAmount);
    } catch (err: unknown) {
      logger.error('Recording an external donation', err);
      Alert.alert(
        'Error',
        messageOf(err) || 'Failed to record donation. Please try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  return {
    visible,
    method,
    amount,
    setAmount,
    isAnonymous,
    toggleAnonymous: () => setIsAnonymous(!isAnonymous),
    saving,
    show,
    prepare,
    skip,
    confirm,
  };
}

export type ExternalDonationConfirmation = ReturnType<
  typeof useExternalDonationConfirmation
>;
