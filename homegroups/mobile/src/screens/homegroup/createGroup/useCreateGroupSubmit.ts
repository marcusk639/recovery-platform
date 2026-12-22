import {useRef, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import {useStripe} from '@stripe/stripe-react-native';
import {
  STRIPE_NOT_READY_MESSAGE,
  useStripeReady,
} from '../../../hooks/stripeReady';
import {useAppDispatch} from '../../../store';
import {createGroup} from '../../../store/slices/groupsSlice';
import type {GroupStackParamList} from '../../../types/navigation';
import {logger} from '../../../utils/logger';
import {buildGroupData} from './createGroupRules';
import {clearPendingAttempt, pendingAttemptId} from './pendingAttempt';
import {logReferralError} from './referralLogging';

type SubmitInput = Parameters<typeof buildGroupData>[0] & {
  referralCode: string;
};

/** idle: can submit; submitting: an attempt is running; created: done. */
export type SubmitPhase = 'idle' | 'submitting' | 'created';

/** The callable's error code on a rejected createGroup, if any. */
const rejectionCode = (action: unknown): unknown =>
  (action as {meta?: {code?: unknown}} | undefined)?.meta?.code;

/**
 * Creates the Stripe payment method, then dispatches createGroup. On success
 * it applies the referral code, if any, and opens the new group in place of
 * the wizard.
 *
 * Single-flight: the lock is a ref taken synchronously on the first press,
 * before any await, because store status only turns 'loading' once
 * createGroup is dispatched, after the payment method exists. A failed
 * attempt releases it so the user can retry; a created group keeps it.
 * Every try sends the user's pending attempt ID (see pendingAttempt.ts), so
 * the server never creates a second group for one attempt.
 */
export function useCreateGroupSubmit() {
  const navigation =
    useNavigation<StackNavigationProp<GroupStackParamList, 'CreateGroup'>>();
  const dispatch = useAppDispatch();
  const {createPaymentMethod} = useStripe();
  const stripeReady = useStripeReady();
  const inFlight = useRef(false);
  const attemptId = useRef<string | null>(null);
  const [phase, setPhase] = useState<SubmitPhase>('idle');

  /** Runs one attempt; resolves true once the group exists. */
  const attempt = async (input: SubmitInput): Promise<boolean> => {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to create a group');
      return false;
    }

    if (!stripeReady) {
      Alert.alert('Payments unavailable', STRIPE_NOT_READY_MESSAGE);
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

    const uid = currentUser.uid;
    if (!attemptId.current) {
      attemptId.current = await pendingAttemptId(uid);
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
    const result = await dispatch(
      createGroup({
        groupData,
        meetings: input.meetings,
        paymentMethodId: paymentMethod.id,
        attemptId: attemptId.current ?? undefined,
        onSuccess: async (group, info) => {
          created = true;
          // Also when the server replayed a group an earlier try created:
          // that attempt is done, so the next wizard starts a new one.
          clearPendingAttempt(uid);
          if (info?.replayed) {
            // This form's details were not used: say whose group opens.
            Alert.alert(
              'Group found',
              'We found the group you started earlier.',
            );
          }
          if (referralCode) {
            try {
              await httpsCallable(
                getFunctions(),
                'applyReferralCode',
              )({
                code: referralCode.toUpperCase(),
                groupId: group.id!,
              });
            } catch (error) {
              // Non-fatal: the group exists, so still open it.
              logReferralError(error);
            }
          }
          // replace, not navigate: a later navigate('CreateGroup') must open
          // a fresh wizard, not return to this locked one.
          navigation.replace('GroupOverview', {
            groupId: group.id!,
            groupName: group.name,
          });
        },
      }),
    );
    if (!created && rejectionCode(result) === 'already-exists') {
      // The server will never accept this attempt again: start a new one,
      // or every retry on this device would fail the same way.
      attemptId.current = null;
      await clearPendingAttempt(uid);
    }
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
