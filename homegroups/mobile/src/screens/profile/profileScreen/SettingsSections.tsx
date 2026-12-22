import React from 'react';
import {Text, View} from 'react-native';
import type {
  NotificationSetting,
  PrivacySetting,
  ProfileSettingsSource,
} from './profileRules';
import {SettingSwitchRow} from './SettingSwitchRow';
import {styles} from './styles';

type PrivacyProps = {
  userData: ProfileSettingsSource | null | undefined;
  onToggle: (setting: PrivacySetting) => void;
};

/** Each switch negates the stored value; the switch's own value is unused. */
export function PrivacySettingsSection({userData, onToggle}: PrivacyProps) {
  const allowDirectMessages =
    userData?.privacySettings?.allowDirectMessages ?? true;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Privacy Settings</Text>
      <SettingSwitchRow
        label="Show Sobriety Time/Date"
        description="Allow others to see your sobriety time/date in groups"
        value={userData?.showSobrietyDate ?? false}
        onValueChange={() => onToggle('showSobrietyDate')}
        thumbOn={userData?.showSobrietyDate}
      />
      <SettingSwitchRow
        label="Show Phone Number"
        description="Allow group members to see your phone number"
        value={userData?.showPhoneNumber ?? false}
        onValueChange={() => onToggle('showPhoneNumber')}
        thumbOn={userData?.showPhoneNumber}
      />
      <SettingSwitchRow
        label="Allow Direct Messages"
        description="Allow members to send you direct messages"
        value={allowDirectMessages}
        onValueChange={() => onToggle('allowDirectMessages')}
        thumbOn={allowDirectMessages}
      />
    </View>
  );
}

type NotificationProps = {
  userData: ProfileSettingsSource | null | undefined;
  saving: {[key: string]: boolean};
  onChange: (setting: NotificationSetting, value: boolean) => void;
};

const NOTIFICATION_ROWS: [NotificationSetting, string, string][] = [
  [
    'meetings',
    'Meeting Reminders',
    'Receive notifications about upcoming meetings',
  ],
  [
    'announcements',
    'Group Announcements',
    'Receive notifications about group announcements',
  ],
  [
    'celebrations',
    'Celebrations',
    'Receive notifications about member celebrations',
  ],
  [
    'dailyReflections',
    'Daily Reflection',
    'Receive a morning recovery thought at 7 AM',
  ],
];

/**
 * Every switch defaults on, but only Daily Reflection's thumb follows that
 * default: the other three show a white thumb until a value is stored.
 */
export function NotificationSettingsSection(props: NotificationProps) {
  const stored = props.userData?.notificationSettings;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Notification Settings</Text>
      </View>
      {NOTIFICATION_ROWS.map(([setting, label, description]) => (
        <SettingSwitchRow
          key={setting}
          label={label}
          description={description}
          value={stored?.[setting] ?? true}
          onValueChange={value => props.onChange(setting, value)}
          thumbOn={
            setting === 'dailyReflections'
              ? stored?.[setting] ?? true
              : stored?.[setting]
          }
          saving={props.saving[setting]}
        />
      ))}
    </View>
  );
}
