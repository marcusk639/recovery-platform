import {useRef, useState} from 'react';
import {Alert} from 'react-native';
import auth from '@react-native-firebase/auth';
import functions from '@react-native-firebase/functions';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import {useStripe} from '@stripe/stripe-react-native';
import {useAppDispatch} from '../../../store';
import {createGroup} from '../../../store/slices/groupsSlice';
import type {GroupStackParamList} from '../../../types/navigation';
import {logger} from '../../../utils/logger';
import {buildGroupData} from './createGroupRules';
import {logReferralError} from './referralLogging';

type SubmitInput = Parameters<typeof buildGroupData>[0] & {
  referralCode: string;
};

/** idle: can submit; submitting: an attempt is running; created: done. */
export type SubmitPhase = 'idle' | 'submitting' | 'created';

/**
 * One ID per wizard, sent with every attempt so createGroupWithSubscription
 * can return the group an earlier, timed-out call already created. It only
 * needs to be unique per user: the server scopes it to the caller's uid.
 */
function newAttemptId(): string {
  const random = Math.random().toString(36).slice(2, 12);
  return `${Date.now().toString(36)}-${random}`;
}

/**
 * Creates the Stripe payment method, then dispatches createGroup. On success
 * it applies the referral code, if any, and opens the new group.
 *
 * Single-flight: the lock is a ref taken synchronously on the first press,
 * before any await, because store status only turns 'loading' once
 * createGroup is dispatched, after the payment method exists. A failed
 * attempt releases it so the user can retry; a created group keeps it.
 */
export function useCreateGroupSubmit() {
  const navigation =
    useNavigation<StackNavigationProp<GroupStackParamList, 'CreateGroup'>>();
  const dispatch = useAppDispatch();
  const {createPaymentMethod} = useStripe();
  const inFlight = useRef(false);
  const [attemptId] = useState(newAttemptId);
  const [phase, setPhase] = useState<SubmitPhase>('idle');

  /** Runs one attempt; resolves true once the group exists. */
  const attempt = async (input: SubmitInput): Promise<boolean> => {
    const currentUser = auth().currentUser;
    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to create a group');
      return false;
    }

    const groupData = buildGroupData(input, currentUser.uid, new Date());
    if (!groupData) {
      // Validation makes this unreachable.
      Alert.alert(
        'Error',
        'A group must have a location specified or at least one meeting.',
      );
      return false;
    }

    // CardForm supplies the card details itself.
    const {paymentMethod, error: paymentMethodError} =
      await createPaymentMethod({
        paymentMethodType: 'Card',
        paymentMethodData: {billingDetails: {}},
      });

    if (paymentMethodError) {
      Alert.alert(
        'Payment Error',
        paymentMethodError.message || 'Failed to create payment method.',
      );
      return false;
    }

    if (!paymentMethod) {
      Alert.alert('Payment Error', 'Payment method not created.');
      return false;
    }

    logger.debug('Payment method created');

    const referralCode = input.referralCode.trim();
    let created = false;
    // The thunk calls onSuccess (without awaiting it) before it fulfils, and
    // resolves rather than throws when it fails, so `created` is set by the
    // time this await returns exactly when the group exists.
    await dispatch(
      createGroup({
        groupData,
        meetings: input.meetings,
        paymentMethodId: paymentMethod.id,
        attemptId,
        onSuccess: async group => {
          created = true;
          if (referralCode) {
            try {
              await functions().httpsCallable('applyReferralCode')({
                code: referralCode.toUpperCase(),
                groupId: group.id!,
              });
            } catch (error) {
              // Non-fatal: the group exists, so still open it.
              logReferralError(error);
            }
          }
          navigation.navigate('GroupOverview', {
            groupId: group.id!,
            groupName: group.name,
          });
        },
      }),
    );
    return created;
  };

  const submit = async (input: SubmitInput): Promise<void> => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setPhase('submitting');
    let created = false;
    try {
      created = await attempt(input);
    } catch (error) {
      // createPaymentMethod is the only call here that can throw.
      logger.warn('Create group attempt failed', error);
      Alert.alert('Payment Error', 'Failed to create payment method.');
    } finally {
      inFlight.current = created;
      setPhase(created ? 'created' : 'idle');
    }
  };

  return {submit, phase};
}
