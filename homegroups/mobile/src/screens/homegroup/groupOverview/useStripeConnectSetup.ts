import {useState} from 'react';
import {Alert, Linking} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';

const RETURN_URL = 'homegroups-app://group-overview';

/** Opens Stripe Connect onboarding for the group's donation account. */
export function useStripeConnectSetup(groupId: string, signedIn: boolean) {
  const [guideVisible, setGuideVisible] = useState(false);
  const [loading, setLoading] = useState(false);

  const startOnboarding = async () => {
    if (!signedIn) {
      Alert.alert('Please sign in', 'You must be signed in to set up payments');
      return;
    }
    setLoading(true);
    try {
      const createAccountLink = httpsCallable<unknown, {url?: string}>(
        getFunctions(),
        'createStripeAccountLink',
      );
      const response = await createAccountLink({
        groupId,
        refreshUrl: RETURN_URL,
        returnUrl: RETURN_URL,
      });
      const {url} = response.data;
      if (!url) {
        throw new Error('No URL received from server');
      }
      Linking.openURL(url);
    } catch (error: unknown) {
      logger.error('Setting up Stripe Connect', error);
      Alert.alert(
        'Error',
        'Failed to set up donations. Please try again later.',
      );
    } finally {
      setLoading(false);
    }
  };

  return {
    guideVisible,
    loading,
    openGuide: () => setGuideVisible(true),
    closeGuide: () => setGuideVisible(false),
    continueFromGuide: () => {
      setGuideVisible(false);
      startOnboarding();
    },
  };
}
