/**
 * RegisterScreen form state: the current step, every field, the validation
 * errors, and moving between steps.
 */
import {useState} from 'react';
import {
  allClear,
  credentialErrors,
  displayNameError,
  NO_ERRORS,
  RegisterErrors,
  RegistrationForm,
  termsError,
  toIsoDay,
} from './registerRules';

export function useRegisterForm() {
  const [step, setStep] = useState<number>(1);

  // Form data
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [useInitialOnly, setUseInitialOnly] = useState<boolean>(false);
  const [recoveryDate, setRecoveryDate] = useState<string>('');
  const [showDatePicker, setShowDatePicker] = useState<boolean>(false);

  // Privacy settings
  const [showRecoveryDate, setShowRecoveryDate] = useState<boolean>(false);
  const [allowDirectMessages, setAllowDirectMessages] = useState<boolean>(true);

  // Terms acceptance
  const [agreeToTerms, setAgreeToTerms] = useState<boolean>(false);
  const [agreeToPrivacyPolicy, setAgreeToPrivacyPolicy] =
    useState<boolean>(false);

  // Form validation errors
  const [errors, setErrors] = useState<RegisterErrors>(NO_ERRORS);

  /** Records a step's messages over the current errors; true when clear. */
  const check = (messages: Partial<RegisterErrors>): boolean => {
    setErrors({...errors, ...messages});
    return allClear(messages);
  };

  const validateStep1 = () =>
    check(credentialErrors(email, password, confirmPassword));
  const validateStep2 = () =>
    check({displayName: displayNameError(displayName)});
  const validateStep3 = () =>
    check({terms: termsError(agreeToTerms, agreeToPrivacyPolicy)});

  const nextStep = (): void => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    } else if (step === 2 && validateStep2()) {
      setStep(3);
    }
  };

  const prevStep = (): void => {
    if (step > 1) {
      setStep(step - 1);
    }
  };

  const handleDateSelect = (date: Date | undefined) => {
    setShowDatePicker(false);
    if (date) {
      setRecoveryDate(toIsoDay(date));
    }
  };

  const form: RegistrationForm = {
    email,
    password,
    displayName,
    useInitialOnly,
    recoveryDate,
    showRecoveryDate,
    allowDirectMessages,
    agreeToTerms,
    agreeToPrivacyPolicy,
  };

  return {
    step,
    values: form,
    confirmPassword,
    errors,
    showDatePicker,
    setEmail,
    setPassword,
    setConfirmPassword,
    setDisplayName,
    setUseInitialOnly,
    setShowRecoveryDate,
    setAllowDirectMessages,
    setShowDatePicker,
    toggleTerms: () => setAgreeToTerms(!agreeToTerms),
    togglePrivacyPolicy: () => setAgreeToPrivacyPolicy(!agreeToPrivacyPolicy),
    handleDateSelect,
    nextStep,
    prevStep,
    validateStep3,
  };
}

export type RegisterFormState = ReturnType<typeof useRegisterForm>;
