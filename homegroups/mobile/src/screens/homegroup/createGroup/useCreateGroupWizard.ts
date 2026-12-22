import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {
  type RouteProp,
  useNavigation,
  useRoute,
} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {CardFormView} from '@stripe/stripe-react-native';
import {useAppSelector} from '../../../store';
import {
  selectGroupsError,
  selectGroupsStatus,
} from '../../../store/slices/groupsSlice';
import type {GroupStackParamList} from '../../../types/navigation';
import {
  EMPTY_ERRORS,
  validateBasics,
  validateGroupLocation,
  validateMeeting,
} from './createGroupRules';
import {useCreateGroupSubmit} from './useCreateGroupSubmit';
import {useGroupBasics} from './useGroupBasics';
import {useGroupLocationForm} from './useGroupLocationForm';
import {useMeetingsEditor} from './useMeetingsEditor';

export const LAST_STEP = 4;

/** The wizard: its four steps' state, validation and navigation. */
export function useCreateGroupWizard() {
  const navigation =
    useNavigation<StackNavigationProp<GroupStackParamList, 'CreateGroup'>>();
  const route = useRoute<RouteProp<GroupStackParamList, 'CreateGroup'>>();
  const initialMeeting = route.params?.meeting;

  const status = useAppSelector(selectGroupsStatus);
  const error = useAppSelector(selectGroupsError);

  const [currentStep, setCurrentStep] = useState<number>(1);
  const [errors, setErrors] = useState(EMPTY_ERRORS);
  const basics = useGroupBasics(initialMeeting);
  const editor = useMeetingsEditor(initialMeeting);
  const place = useGroupLocationForm();
  const [cardDetails, setCardDetails] = useState<CardFormView.Details | null>(
    null,
  );
  const {submit: submitGroup, phase} = useCreateGroupSubmit();
  const {meetings, currentMeeting} = editor;
  // Loading from the first press, not just while the store is 'loading':
  // the store only gets there after the payment method exists.
  const isLoading = status === 'loading' || phase === 'submitting';
  const isCreated = phase === 'created';

  // Alerts every new groups error, including one left from earlier.
  useEffect(() => {
    if (error) {
      Alert.alert('Error', error);
    }
  }, [error]);

  const validateStep1 = (): boolean => {
    const result = validateBasics(basics, errors);
    setErrors(result.errors);
    return result.isValid;
  };

  const validateStep2 = (): boolean => {
    if (meetings.length === 0) {
      Alert.alert('Error', 'Please add at least one meeting.');
      return false;
    }
    if (!currentMeeting) {
      Alert.alert('Error', 'Invalid meeting selection.');
      return false;
    }
    // Only the meeting on screen is checked.
    const {errors: next, messages} = validateMeeting(currentMeeting, errors);
    setErrors(next);
    if (messages.length > 0) {
      Alert.alert('Please Fix These Errors', messages.join('\n'));
    }
    return messages.length === 0;
  };

  const validateStep3 = (): boolean => {
    const result = validateGroupLocation(
      place.useCustomGroupLocation,
      place.groupLocation,
      meetings.length,
      errors,
    );
    if (result.alert) {
      Alert.alert('Error', result.alert);
    }
    setErrors(result.errors);
    return result.isValid;
  };

  const validateStep4 = (): boolean => {
    if (!cardDetails?.complete) {
      Alert.alert('Payment Required', 'Please enter your payment details.');
      return false;
    }
    return true;
  };

  const nextStep = (): void => {
    if (currentStep === 1 && validateStep1()) {
      editor.ensureMeeting(basics.groupName, basics.groupType);
      setCurrentStep(2);
    } else if (currentStep === 2 && validateStep2()) {
      setCurrentStep(3);
    } else if (currentStep === 3 && validateStep3()) {
      setCurrentStep(4);
    } else if (currentStep === LAST_STEP && validateStep4()) {
      submitGroup({
        groupName: basics.groupName,
        groupDescription: basics.groupDescription,
        groupType: basics.groupType,
        useCustomGroupLocation: place.useCustomGroupLocation,
        groupLocation: place.groupLocation,
        meetings,
        referralCode: place.referralCode,
      });
    }
  };

  const prevStep = (): void => {
    if (currentStep > 1) {
      if (currentStep === LAST_STEP) {
        // CardForm unmounts with step 4 and comes back empty.
        setCardDetails(null);
      }
      setCurrentStep(currentStep - 1);
    } else {
      // Unreachable: step 1 has no Back button.
      navigation.goBack();
    }
  };

  return {
    currentStep,
    errors,
    isLoading,
    isCreated,
    basics,
    editor,
    place,
    cardDetails,
    setCardDetails,
    nextStep,
    prevStep,
  };
}
