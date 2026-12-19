import React from 'react';
import {Text, View} from 'react-native';
import {Button} from '../../../components/common/Button';
import {SwitchRow} from './fieldRows';
import {styles} from './styles';
import {ProfileSettingsForm} from './useProfileSettingsForm';

type Props = {form: ProfileSettingsForm; loading: boolean};

export function PrivacySettingsSection({form, loading}: Props) {
  const {privacy} = form;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Privacy Settings</Text>
      <SwitchRow
        label="Share recovery date with groups"
        value={privacy.showRecoveryDate}
        onValueChange={privacy.setShowRecoveryDate}
        helper="Allow your recovery date to be visible to members of your home groups."
      />
      <SwitchRow
        label="Share phone number with groups"
        value={privacy.showPhoneNumber}
        onValueChange={privacy.setShowPhoneNumber}
        helper="Allow your phone number to be visible to members of your home groups. They will be able to call or text you directly."
      />
      <SwitchRow
        label="Allow direct messages"
        value={privacy.allowDirectMessages}
        onValueChange={privacy.setAllowDirectMessages}
        helper="Allow other members to send you private messages."
      />
      <Button
        title="Save Privacy Settings"
        onPress={privacy.save}
        loading={loading}
        disabled={loading}
        style={styles.sectionButton}
      />
    </View>
  );
}

export function NotificationSettingsSection({form, loading}: Props) {
  const {notifications} = form;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Notification Settings</Text>
      <SwitchRow
        label="Meeting Reminders"
        value={notifications.meetings}
        onValueChange={notifications.setMeetings}
        helper="Receive notifications before your scheduled meetings."
      />
      <SwitchRow
        label="Group Announcements"
        value={notifications.announcements}
        onValueChange={notifications.setAnnouncements}
        helper="Receive notifications for announcements from your groups."
      />
      <SwitchRow
        label="Celebrations"
        value={notifications.celebrations}
        onValueChange={notifications.setCelebrations}
        helper="Receive notifications for sobriety milestones and celebrations."
      />
      <SwitchRow
        label="Daily Reflections"
        value={notifications.dailyReflections}
        onValueChange={notifications.setDailyReflections}
        helper="Receive a daily recovery reflection each morning."
      />
      <Button
        title="Save Notification Settings"
        onPress={notifications.save}
        loading={loading}
        disabled={loading}
        style={styles.sectionButton}
      />
    </View>
  );
}
