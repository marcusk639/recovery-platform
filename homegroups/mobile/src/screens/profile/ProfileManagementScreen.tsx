// src/screens/profile/ProfileManagementScreen.tsx

import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {TAB_ROOT_EDGES} from '../../navigation/safeAreaEdges';
import {StackNavigationProp} from '@react-navigation/stack';
import DatePicker from '../../components/common/DatePicker';
import {
  DataPrivacySection,
  LegalSection,
} from './profileManagement/AccountSections';
import {DeleteAccountModal} from './profileManagement/DeleteAccountModal';
import {PersonalInfoSection} from './profileManagement/PersonalInfoSection';
import {
  ProfileManagementHeader,
  ProfilePhotoSection,
} from './profileManagement/ProfileManagementHeader';
import {
  NotificationSettingsSection,
  PrivacySettingsSection,
} from './profileManagement/SettingsSections';
import {styles} from './profileManagement/styles';
import {useAccountDeletion} from './profileManagement/useAccountDeletion';
import {useDataExport} from './profileManagement/useDataExport';
import {usePersonalInfoForm} from './profileManagement/usePersonalInfoForm';
import {usePhotoUpload} from './profileManagement/usePhotoUpload';
import {
  useProfileStore,
  useProfileSync,
} from './profileManagement/useProfileLoader';
import {useProfileSettingsForm} from './profileManagement/useProfileSettingsForm';

// Define the navigation param list for the Profile stack
type ProfileStackParamList = {
  ProfileMain: undefined;
  ProfileManagement: undefined;
};

type ProfileManagementScreenProps = {
  navigation: StackNavigationProp<ProfileStackParamList, 'ProfileManagement'>;
};

const ProfileManagementScreen: React.FC<ProfileManagementScreenProps> = ({
  navigation,
}) => {
  const {userData, authStatus, authError, loading} = useProfileStore();
  const photo = usePhotoUpload();
  const personal = usePersonalInfoForm();
  const settings = useProfileSettingsForm(userData);
  const dataExport = useDataExport();
  const deletion = useAccountDeletion();

  useProfileSync({
    userData,
    authStatus,
    authError,
    syncForm: (source, currentUser) => {
      photo.syncFrom(source);
      personal.syncFrom(source, currentUser.phoneNumber);
      settings.syncFrom(source);
    },
  });

  if (loading || !userData) {
    return (
      <SafeAreaView edges={TAB_ROOT_EDGES} style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Loading profile...</Text>
      </SafeAreaView>
    );
  }

  const {recoveryDate} = personal;
  return (
    <SafeAreaView edges={TAB_ROOT_EDGES} style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardContainer}>
        <ScrollView style={styles.scrollContainer}>
          <ProfileManagementHeader onBack={() => navigation.goBack()} />
          <ProfilePhotoSection
            photoURL={photo.photoURL}
            displayName={userData?.displayName}
            uploading={photo.uploadingPhoto}
            loading={loading}
            onChoose={photo.handleChoosePhoto}
          />
          <PersonalInfoSection
            form={personal}
            userData={userData}
            loading={loading}
          />
          <PrivacySettingsSection form={settings} loading={loading} />
          <NotificationSettingsSection form={settings} loading={loading} />
          <DataPrivacySection
            exportingData={dataExport.exportingData}
            onExport={dataExport.confirmExport}
            onDelete={deletion.confirmDeletion}
          />
          <LegalSection />
        </ScrollView>
      </KeyboardAvoidingView>

      <DatePicker
        visible={recoveryDate.showPicker}
        onClose={recoveryDate.closePicker}
        onSelect={recoveryDate.handleDateSelect}
        initialDate={
          recoveryDate.value ? new Date(recoveryDate.value) : new Date()
        }
        maxDate={new Date()}
      />

      <DeleteAccountModal deletion={deletion} />
    </SafeAreaView>
  );
};

export default ProfileManagementScreen;
