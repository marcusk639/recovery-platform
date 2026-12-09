import {useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  updateSponsorSettings,
  updateUserNotificationSettings,
  updateUserPrivacySettings,
} from '../../../store/slices/authSlice';
import {logger} from '../../../utils/logger';
import {
  buildNotificationPayload,
  buildPrivacyPayload,
  buildSponsorPayload,
  errorMessage,
} from './profileRules';
import type {
  NotificationSetting,
  PrivacySetting,
  ProfileSettingsSource,
} from './profileRules';

/** The privacy, notification and sponsorship switches. */
export function useProfileSettings(
  userData: ProfileSettingsSource | null | undefined,
) {
  const dispatch = useAppDispatch();
  // A notification switch shows a spinner while its own save is in flight.
  const [savingNotification, setSavingNotification] = useState<{
    [key: string]: boolean;
  }>({});

  const changeNotification = async (
    setting: NotificationSetting,
    value: boolean,
  ) => {
    setSavingNotification(prev => ({...prev, [setting]: true}));
    try {
      await dispatch(
        updateUserNotificationSettings(
          buildNotificationPayload(userData, setting, value),
        ),
      ).unwrap();
    } catch (error) {
      Alert.alert(
        'Error',
        errorMessage(error, 'Failed to update notification settings'),
      );
    } finally {
      setSavingNotification(prev => ({...prev, [setting]: false}));
    }
  };

  const togglePrivacy = async (setting: PrivacySetting) => {
    if (!userData) {
      return;
    }
    try {
      await dispatch(
        updateUserPrivacySettings(buildPrivacyPayload(userData, setting)),
      ).unwrap();
    } catch (error) {
      logger.error('Updating privacy settings', error);
      Alert.alert(
        'Error',
        errorMessage(
          error,
          'Failed to update privacy settings. Please try again.',
        ),
      );
    }
  };

  // Fire and forget: the result is neither awaited nor reported.
  const setSponsorAvailable = (isAvailable: boolean) => {
    dispatch(updateSponsorSettings(buildSponsorPayload(userData, isAvailable)));
  };

  return {
    savingNotification,
    changeNotification,
    togglePrivacy,
    setSponsorAvailable,
  };
}
