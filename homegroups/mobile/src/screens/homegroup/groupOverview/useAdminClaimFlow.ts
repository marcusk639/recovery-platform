import {useState} from 'react';
import {Alert} from 'react-native';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {
  joinGroup,
  requestGroupAdminAccess,
} from '../../../store/slices/groupsSlice';
import {logger} from '../../../utils/logger';

type Step = 'closed' | 'claim' | 'valueProp' | 'payment';

/**
 * Claim an unclaimed group: explain the connection, see the value prop, pay,
 * then get admin access. Admin access is granted only after payment succeeds.
 */
export function useAdminClaimFlow(
  groupId: string,
  currentUser: FirebaseAuthTypes.User | null,
  showClaimBanner: boolean,
) {
  const dispatch = useAppDispatch();
  const [step, setStep] = useState<Step>('closed');
  const [message, setMessage] = useState('');
  const [bannerVisible, setBannerVisible] = useState(showClaimBanner);

  const openClaim = () => setStep('claim');

  const cancelClaim = () => {
    setStep('closed');
    setMessage('');
  };

  const acceptBanner = () => {
    setBannerVisible(false);
    setStep('claim');
  };

  const continueToPayment = () => {
    if (!currentUser) {
      Alert.alert(
        'Please sign in',
        'You must be signed in to request admin access',
      );
      return;
    }
    if (!message.trim()) {
      Alert.alert(
        'Message Required',
        'Please explain your connection to this group.',
      );
      return;
    }
    setStep('valueProp');
  };

  const completeSubscription = async (subscriptionId: string) => {
    setStep('closed');
    try {
      await dispatch(
        requestGroupAdminAccess({
          groupId,
          userId: currentUser!.uid,
          message,
          subscriptionId,
        }),
      ).unwrap();
      await dispatch(joinGroup(groupId)).unwrap();
      Alert.alert(
        'Success!',
        'Your subscription is active and you have been added as an admin.',
      );
      setMessage('');
    } catch (error) {
      logger.error('Completing admin request after payment', error);
      Alert.alert(
        'Error',
        'Payment was successful but we could not complete the admin request. Please contact support.',
      );
    }
  };

  const failSubscription = (error: string) => {
    setStep('closed');
    Alert.alert('Payment Failed', error);
  };

  return {
    message,
    setMessage,
    bannerVisible,
    dismissBanner: () => setBannerVisible(false),
    acceptBanner,
    claimVisible: step === 'claim',
    valuePropVisible: step === 'valueProp',
    paymentVisible: step === 'payment',
    openClaim,
    // The system back gesture closes the modal but keeps the draft message.
    closeClaim: () => setStep('closed'),
    cancelClaim,
    continueToPayment,
    // Closing the value prop or the payment page returns to the claim modal.
    backToClaim: openClaim,
    startPayment: () => setStep('payment'),
    completeSubscription,
    failSubscription,
  };
}
