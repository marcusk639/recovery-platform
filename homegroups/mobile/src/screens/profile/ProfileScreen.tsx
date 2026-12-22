import React from 'react';
import {KeyboardAvoidingView, Platform, ScrollView} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {TAB_ROOT_EDGES} from '../../navigation/safeAreaEdges';
import {useNavigation} from '@react-navigation/native';
import DateTimePickerModal from 'react-native-modal-datetime-picker';
import {FEATURE_FLAGS} from '../../config/featureFlags';
import {styles} from './profileScreen/styles';
import type {
  ProfileRoute,
  ProfileScreenNavigationProp,
} from './profileScreen/types';
import {
  useProfileData,
  useSignOutConfirm,
} from './profileScreen/useProfileData';
import {useProfileFieldEditors} from './profileScreen/useProfileFieldEditors';
import {useSobrietyDatePicker} from './profileScreen/useSobrietyDatePicker';
import {usePhotoUpload} from './profileScreen/usePhotoUpload';
import {useCheckInStreak} from './profileScreen/useCheckInStreak';
import {useProfileSettings} from './profileScreen/useProfileSettings';
import {ProfileHeader} from './profileScreen/ProfileHeader';
import {
  DisplayNameSection,
  PhoneNumberSection,
  SobrietyDateSection,
} from './profileScreen/ProfileFieldSections';
import {
  RecoveryJourneyCard,
  SobrietyTrackerCard,
} from './profileScreen/RecoveryCards';
import {StreakCard} from './profileScreen/StreakCard';
import {ResourceLinks} from './profileScreen/ResourceLinks';
import {
  NotificationSettingsSection,
  PrivacySettingsSection,
} from './profileScreen/SettingsSections';
import {
  DailyEngagementSection,
  SponsorshipSection,
} from './profileScreen/EngagementSections';
import {AccountSection} from './profileScreen/AccountSection';

const ProfileScreen: React.FC = () => {
  const navigation = useNavigation<ProfileScreenNavigationProp>();
  const goTo = (route: ProfileRoute) => navigation.navigate(route);

  const {user, userData, authStatus} = useProfileData();
  const fields = useProfileFieldEditors({user, userData, authStatus});
  const sobriety = useSobrietyDatePicker(
    {user, userData, authStatus},
    fields.closeEditor,
  );
  const photo = usePhotoUpload();
  const streak = useCheckInStreak();
  const settings = useProfileSettings(userData);
  const confirmSignOut = useSignOutConfirm(user?.uid);
  const sobrietyStartDate = userData?.sobrietyStartDate;

  return (
    <SafeAreaView
      edges={TAB_ROOT_EDGES}
      style={styles.container}
      testID="profile-screen">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardContainer}>
        <ScrollView style={styles.scrollView} testID="profile-scroll-view">
          <ProfileHeader
            userData={userData}
            uploadingPhoto={photo.uploadingPhoto}
            onChoosePhoto={photo.choosePhoto}
          />
          <DisplayNameSection
            editing={fields.editingSection === 'name'}
            onToggle={() => fields.toggleSection('name')}
            stored={userData?.displayName}
            draft={fields.newDisplayName}
            onChangeDraft={fields.setNewDisplayName}
            onSave={fields.saveDisplayName}
            saving={fields.saving.name}
          />
          <PhoneNumberSection
            editing={fields.editingSection === 'phone'}
            onToggle={() => fields.toggleSection('phone')}
            stored={userData?.phoneNumber}
            draft={fields.phoneNumber}
            onChangeDraft={fields.setPhoneNumber}
            onSave={fields.savePhoneNumber}
            saving={fields.saving.phone}
          />
          <SobrietyDateSection
            editing={fields.editingSection === 'sobriety'}
            onToggle={() => fields.toggleSection('sobriety')}
            stored={sobrietyStartDate}
            onPickDate={sobriety.showDatePicker}
            onClear={sobriety.clearSobrietyDate}
          />

          {/* My Recovery Journey — V4.3, hidden ("no audience" — who reads it?) */}
          {FEATURE_FLAGS.SHOW_V4_ANALYTICS_MY_RECOVERY_JOURNEY && (
            <RecoveryJourneyCard onPress={() => goTo('MyRecoveryJourney')} />
          )}
          {sobrietyStartDate && (
            <SobrietyTrackerCard
              sobrietyStartDate={sobrietyStartDate}
              onPress={() => goTo('SobrietyTracker')}
            />
          )}
          <StreakCard
            streakData={streak.streakData}
            checkingIn={streak.checkingIn}
            onCheckIn={streak.checkIn}
          />
          <ResourceLinks goTo={goTo} />

          <PrivacySettingsSection
            userData={userData}
            onToggle={settings.togglePrivacy}
          />
          <NotificationSettingsSection
            userData={userData}
            saving={settings.savingNotification}
            onChange={settings.changeNotification}
          />
          <SponsorshipSection
            userData={userData}
            onAvailableChange={settings.setSponsorAvailable}
            goTo={goTo}
          />
          <DailyEngagementSection goTo={goTo} />
          <AccountSection onSignOut={confirmSignOut} />
        </ScrollView>
      </KeyboardAvoidingView>

      <DateTimePickerModal
        isVisible={sobriety.isDatePickerVisible}
        mode="date"
        date={sobriety.tempSobrietyDate || new Date()}
        maximumDate={new Date()}
        onConfirm={sobriety.confirmDate}
        onCancel={sobriety.hideDatePicker}
      />
    </SafeAreaView>
  );
};

export default ProfileScreen;
