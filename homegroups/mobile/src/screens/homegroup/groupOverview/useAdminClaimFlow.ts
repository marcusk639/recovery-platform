import {useRef, useState} from 'react';
import {Alert} from 'react-native';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import {useAppDispatch} from '../../../store';
import {
  joinGroup,
  refreshGroupById,
  requestGroupAdminAccess,
} from '../../../store/slices/groupsSlice';
import {logger} from '../../../utils/logger';
import {SUPPORT_EMAIL} from '../../../config/support';

type Step = 'closed' | 'claim' | 'valueProp' | 'payment';

/** What the payment page has reported for the current payment attempt. */
type PaymentProgress = {sawSuccess: boolean; gotId: boolean; granting: boolean};
const freshPayment = (): PaymentProgress => ({
  sawSuccess: false,
  gotId: false,
  granting: false,
});

const CONTACT_SUPPORT = `Please contact support at ${SUPPORT_EMAIL}.`;
const SUPPORT_MESSAGE = `Payment was successful but we could not complete the admin request. ${CONTACT_SUPPORT}`;

// Codes requestAdminAccessWithSubscription uses to refuse a claim. Their
// messages are written for the user; other failures' messages are not.
const REFUSAL_CODES = new Set([
  'failed-precondition',
  'already-exists',
  'permission-denied',
  'invalid-argument',
  'not-found',
]);

/** The support alert, with the server's reason when it refused the claim. */
function supportMessage(error: unknown): string {
  const {code, message} = (error ?? {}) as {code?: unknown; message?: unknown};
  if (
    typeof code !== 'string' ||
    typeof message !== 'string' ||
    !message.trim() ||
    !REFUSAL_CODES.has(code.replace(/^functions\//, ''))
  ) {
    return SUPPORT_MESSAGE;
  }
  const reason = /[.!?]$/.test(message.trim())
    ? message.trim()
    : `${message.trim()}.`;
  const prefix = `Payment was successful but we could not complete the admin request: ${reason}`;
  return /support/i.test(reason)
    ? `${prefix} Email ${SUPPORT_EMAIL}.`
    : `${prefix} ${CONTACT_SUPPORT}`;
}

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
  const payment = useRef(freshPayment());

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

  const startPayment = () => {
    payment.current = freshPayment();
    setStep('payment');
  };

  // Whether the signed-in user is an admin of the group per a fresh read.
  const isNowAdmin = async (): Promise<boolean> => {
    try {
      const group = await dispatch(refreshGroupById(groupId)).unwrap();
      return (group.admins ?? []).includes(currentUser!.uid);
    } catch (error) {
      logger.warn('Re-reading the group after a failed admin grant', error);
      return false;
    }
  };

  const grantAdmin = async (subscriptionId: string): Promise<boolean> => {
    try {
      await dispatch(
        requestGroupAdminAccess({
          groupId,
          userId: currentUser!.uid,
          message,
          subscriptionId,
        }),
      ).unwrap();
    } catch (error) {
      // The web payment page grants admin before it reports success, so the
      // grant can have happened even though this confirming call failed.
      // Only a user who is not an admin needs support.
      if (!(await isNowAdmin())) {
        logger.error('Completing admin request after payment', error);
        Alert.alert('Error', supportMessage(error));
        return false;
      }
      logger.warn('Admin grant confirmed by re-reading the group', error);
    }
    try {
      // Adds the membership and refreshes the user's claims.
      await dispatch(joinGroup(groupId)).unwrap();
    } catch (error) {
      // Admin access is granted either way; the user can still join from the
      // group screen.
      logger.error('Joining the group after an admin grant', error);
    }
    Alert.alert(
      'Success!',
      'Your subscription is active and you have been added as an admin.',
    );
    setMessage('');
    return true;
  };

  const completeSubscription = async (subscriptionId: string) => {
    const progress = payment.current;
    progress.sawSuccess = true;
    // The success URL can arrive without an id before the page's message
    // brings it. Keep the page open and wait for the id.
    if (!subscriptionId) {
      logger.warn('Payment success reported without a subscription id');
      return;
    }
    progress.gotId = true;
    // The page can report success more than once (URL and page message);
    // grant once, so the user sees a single result.
    if (progress.granting) {
      return;
    }
    // Once per payment: after a failed grant the page is gone, so the
    // support alert in grantAdmin is the user's path forward.
    progress.granting = true;
    setStep('closed');
    await grantAdmin(subscriptionId);
  };

  // A user who has paid is never sent back into the claim flow to pay again.
  const closePayment = () => {
    const progress = payment.current;
    if (!progress.sawSuccess) {
      setStep('claim');
      return;
    }
    setStep('closed');
    if (!progress.gotId) {
      logger.error('Payment page closed after success without an id');
      Alert.alert('Error', SUPPORT_MESSAGE);
    }
  };

  const failSubscription = (error: string) => {
    // After a success report, a page error (e.g. a failed sub-resource load)
    // is not a payment failure; closing would lose the id still to come.
    if (payment.current.sawSuccess) {
      logger.warn('Payment page error after success was reported');
      return;
    }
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
    // Closing the value prop returns to the claim modal.
    backToClaim: openClaim,
    startPayment,
    closePayment,
    completeSubscription,
    failSubscription,
  };
}
