/**
 * Pure rules for RegisterScreen: per-step validation, the registration
 * payload, error wording and date formatting. No React, no Firebase.
 */
import {validateEmail, validatePassword} from '../../../utils/validation';

export type RegisterStep = 1 | 2 | 3;

export type RegisterErrors = {
  email: string;
  password: string;
  confirmPassword: string;
  displayName: string;
  terms: string;
};

export const NO_ERRORS: RegisterErrors = {
  email: '',
  password: '',
  confirmPassword: '',
  displayName: '',
  terms: '',
};

export const TERMS_URL = 'https://recovery-connect-cad4b.web.app/terms';
export const PRIVACY_URL = 'https://recovery-connect-cad4b.web.app/privacy';

export const TERMS_ERROR =
  'You must agree to the Terms of Service and Privacy Policy';

export const SOCIAL_FAILURE = {
  title: 'Social Sign In Failed',
  message:
    'There was a problem signing in. Please try again or use email registration.',
};

export const REGISTRATION_ERROR_TITLE = 'Registration Error';

/** Step 1: email, password and its confirmation. */
export function credentialErrors(
  email: string,
  password: string,
  confirmPassword: string,
): Pick<RegisterErrors, 'email' | 'password' | 'confirmPassword'> {
  return {
    email: validateEmail(email) || '',
    password: validatePassword(password) || '',
    confirmPassword:
      password !== confirmPassword ? 'Passwords do not match' : '',
  };
}

/** Step 2: a display name with at least one non-space character. */
export const displayNameError = (displayName: string): string =>
  !displayName.trim() ? 'Name is required' : '';

/** Step 3: both the terms and the privacy policy must be accepted. */
export const termsError = (
  agreeToTerms: boolean,
  agreeToPrivacyPolicy: boolean,
): string => (!agreeToTerms || !agreeToPrivacyPolicy ? TERMS_ERROR : '');

/** True when every message in the set is empty. */
export const allClear = (messages: Record<string, string>): boolean =>
  Object.values(messages).every(message => !message);

/** The name other members see: as typed, or its first character and a dot. */
export const publicDisplayName = (
  displayName: string,
  useInitialOnly: boolean,
): string => (useInitialOnly ? displayName.charAt(0) + '.' : displayName);

export type RegistrationForm = {
  email: string;
  password: string;
  displayName: string;
  useInitialOnly: boolean;
  recoveryDate: string;
  showRecoveryDate: boolean;
  allowDirectMessages: boolean;
  agreeToTerms: boolean;
  agreeToPrivacyPolicy: boolean;
};

/** The payload sent to registerWithEmail. */
export function buildRegistration(form: RegistrationForm) {
  return {
    email: form.email,
    password: form.password,
    displayName: publicDisplayName(form.displayName, form.useInitialOnly),
    recoveryDate: form.recoveryDate || undefined,
    privacySettings: {
      showRecoveryDate: form.showRecoveryDate,
      allowDirectMessages: form.allowDirectMessages,
    },
    agreeToTerms: form.agreeToTerms, // This should be logged in the user record
    agreeToPrivacyPolicy: form.agreeToPrivacyPolicy, // This should be logged in the user record
  };
}

/** The alert message for a failed registration, from the error's message. */
export function registrationErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    // Handle specific Firebase errors
    if (error.message.includes('email-already-in-use')) {
      return 'This email is already registered. Please use a different email or sign in.';
    }
    if (error.message.includes('invalid-email')) {
      return 'The email address is not valid.';
    }
    if (error.message.includes('weak-password')) {
      return 'The password is too weak. Please choose a stronger password.';
    }
  }
  return 'Registration failed. Please try again.';
}

/** A picked date as YYYY-MM-DD, taken from its UTC ISO string. */
export const toIsoDay = (date: Date): string =>
  date.toISOString().split('T')[0];

/** A stored YYYY-MM-DD for display, e.g. "May 15, 2020"; '' stays ''. */
export function formatDateForDisplay(dateString: string): string {
  if (!dateString) {
    return '';
  }
  try {
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return dateString;
  }
}
