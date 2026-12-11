import {useCallback, useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch} from '../../../store';
import {
  updateUserNotificationSettings,
  updateUserPrivacySettings,
} from '../../../store/slices/authSlice';
import {logger} from '../../../utils/logger';
import {
  ProfileSource,
  errorMessage,
  notificationSettingsChanged,
  settingsValuesFrom,
} from './profileManagementRules';

/** The privacy and notification switches; nothing saves until Save. */
export function useProfileSettingsForm(userData: ProfileSource | null) {
  const dispatch = useAppDispatch();

  const [showRecoveryDate, setShowRecoveryDate] = useState<boolean>(false);
  const [showPhoneNumber, setShowPhoneNumber] = useState<boolean>(false);
  const [allowDirectMessages, setAllowDirectMessages] = useState<boolean>(true);
  const [meetingNotifications, setMeetingNotifications] =
    useState<boolean>(true);
  const [announcementNotifications, setAnnouncementNotifications] =
    useState<boolean>(true);
  const [celebrationNotifications, setCelebrationNotifications] =
    useState<boolean>(true);
  const [dailyReflectionsNotifications, setDailyReflectionsNotifications] =
    useState<boolean>(true);

  const syncFrom = useCallback((source: ProfileSource) => {
    const values = settingsValuesFrom(source);
    setShowRecoveryDate(values.showRecoveryDate);
    setShowPhoneNumber(values.showPhoneNumber);
    setAllowDirectMessages(values.allowDirectMessages);
    setMeetingNotifications(values.meetings);
    setAnnouncementNotifications(values.announcements);
    setCelebrationNotifications(values.celebrations);
    setDailyReflectionsNotifications(values.dailyReflections);
  }, []);

  const savePrivacySettings = async () => {
    try {
      await dispatch(
        updateUserPrivacySettings({
          showSobrietyDate: showRecoveryDate,
          showPhoneNumber,
          allowDirectMessages,
        }),
      ).unwrap();
    } catch (error: any) {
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

  const saveNotificationSettings = async () => {
    try {
      const form = {
        meetings: meetingNotifications,
        announcements: announcementNotifications,
        celebrations: celebrationNotifications,
        dailyReflections: dailyReflectionsNotifications,
      };
      if (notificationSettingsChanged(form, userData?.notificationSettings)) {
        await dispatch(updateUserNotificationSettings(form)).unwrap();
      } else {
        Alert.alert('Info', 'No changes were made to notification settings.');
      }
    } catch (error: any) {
      logger.error('Updating notification settings', error);
      Alert.alert(
        'Error',
        errorMessage(
          error,
          'Failed to update notification settings. Please try again.',
        ),
      );
    }
  };

  return {
    syncFrom,
    privacy: {
      showRecoveryDate,
      setShowRecoveryDate,
      showPhoneNumber,
      setShowPhoneNumber,
      allowDirectMessages,
      setAllowDirectMessages,
      save: savePrivacySettings,
    },
    notifications: {
      meetings: meetingNotifications,
      setMeetings: setMeetingNotifications,
      announcements: announcementNotifications,
      setAnnouncements: setAnnouncementNotifications,
      celebrations: celebrationNotifications,
      setCelebrations: setCelebrationNotifications,
      dailyReflections: dailyReflectionsNotifications,
      setDailyReflections: setDailyReflectionsNotifications,
      save: saveNotificationSettings,
    },
  };
}

export type ProfileSettingsForm = ReturnType<typeof useProfileSettingsForm>;
