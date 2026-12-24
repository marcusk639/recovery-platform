/**
 * RegisterScreen auth calls: email registration and Google/Apple sign-in,
 * with the shared loading flag. Success needs no navigation here: the auth
 * state listener moves the user on.
 */
import {useState} from 'react';
import {Alert} from 'react-native';
import {
  registerWithEmail,
  signInWithApple,
  signInWithGoogle,
} from '../../../services/firebase/auth';
import {
  buildRegistration,
  REGISTRATION_ERROR_TITLE,
  registrationErrorMessage,
  RegistrationForm,
  SOCIAL_FAILURE,
} from './registerRules';

export function useRegisterSubmit(
  form: RegistrationForm,
  validateTerms: () => boolean,
) {
  const [loading, setLoading] = useState<boolean>(false);

  const handleRegister = async (): Promise<void> => {
    if (!validateTerms()) {
      return;
    }

    setLoading(true);
    try {
      await registerWithEmail(buildRegistration(form));
    } catch (error) {
      Alert.alert(REGISTRATION_ERROR_TITLE, registrationErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const handleSocialSignIn = async (
    provider: 'google' | 'apple',
  ): Promise<void> => {
    setLoading(true);
    try {
      switch (provider) {
        case 'google':
          await signInWithGoogle();
          break;
        case 'apple':
          await signInWithApple();
          break;
      }
    } catch {
      Alert.alert(SOCIAL_FAILURE.title, SOCIAL_FAILURE.message);
    } finally {
      setLoading(false);
    }
  };

  return {loading, handleRegister, handleSocialSignIn};
}
