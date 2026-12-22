import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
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

/**
 * Creates the Stripe payment method, then dispatches createGroup. On success
 * it applies the referral code, if any, and opens the new group. Nothing
 * guards against a second press while the payment method is being created.
 */
export function useCreateGroupSubmit() {
  const navigation =
    useNavigation<StackNavigationProp<GroupStackParamList, 'CreateGroup'>>();
  const dispatch = useAppDispatch();
  const {createPaymentMethod} = useStripe();

  return async (input: SubmitInput): Promise<void> => {
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to create a group');
      return;
    }

    const groupData = buildGroupData(input, currentUser.uid, new Date());
    if (!groupData) {
      // Validation makes this unreachable.
      Alert.alert(
        'Error',
        'A group must have a location specified or at least one meeting.',
      );
      return;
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
      return;
    }

    if (!paymentMethod) {
      Alert.alert('Payment Error', 'Payment method not created.');
      return;
    }

    logger.debug('Payment method created');

    const referralCode = input.referralCode.trim();
    dispatch(
      createGroup({
        groupData,
        meetings: input.meetings,
        paymentMethodId: paymentMethod.id,
        onSuccess: async group => {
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
          navigation.navigate('GroupOverview', {
            groupId: group.id!,
            groupName: group.name,
          });
        },
      }),
    );
  };
}
