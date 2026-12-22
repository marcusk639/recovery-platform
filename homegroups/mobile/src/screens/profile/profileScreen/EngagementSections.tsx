import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import type {StyleProp, ViewStyle} from 'react-native';
import Icon from '@react-native-vector-icons/ionicons/static';
import type {IoniconsIconName} from '@react-native-vector-icons/ionicons/static';
import {SettingSwitchRow} from './SettingSwitchRow';
import type {ProfileSettingsSource} from './profileRules';
import {styles} from './styles';
import type {GoTo, ProfileRoute} from './types';

type LinkProps = {
  route: ProfileRoute;
  testID: string;
  icon: IoniconsIconName;
  iconColor: string;
  title: string;
  description: string;
  goTo: GoTo;
  style?: StyleProp<ViewStyle>;
};

/** A bordered row linking to another profile screen. */
function LinkRow(props: LinkProps) {
  return (
    <TouchableOpacity
      style={[styles.sponsorshipLink, props.style]}
      onPress={() => props.goTo(props.route)}
      testID={props.testID}>
      <View style={styles.sponsorshipLinkContent}>
        <Icon name={props.icon} size={22} color={props.iconColor} />
        <View style={styles.sponsorshipLinkText}>
          <Text style={styles.sponsorshipLinkTitle}>{props.title}</Text>
          <Text style={styles.sponsorshipLinkDescription}>
            {props.description}
          </Text>
        </View>
      </View>
      <Icon name="chevron-forward" size={20} color="#BDBDBD" />
    </TouchableOpacity>
  );
}

type SponsorshipProps = {
  userData: ProfileSettingsSource | null | undefined;
  onAvailableChange: (value: boolean) => void;
  goTo: GoTo;
};

export function SponsorshipSection(props: SponsorshipProps) {
  const isAvailable = props.userData?.sponsorSettings?.isAvailable;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Sponsorship</Text>
      </View>
      <SettingSwitchRow
        label="Available to sponsor"
        description="Indicate if you're available to sponsor others"
        value={isAvailable ?? false}
        onValueChange={props.onAvailableChange}
        thumbOn={isAvailable}
      />
      <LinkRow
        route="MySponsorships"
        testID="profile-my-sponsorships-button"
        icon="people-outline"
        iconColor="#2196F3"
        title="View My Sponsorships"
        description="Manage your sponsor and sponsee relationships"
        goTo={props.goTo}
      />
    </View>
  );
}

const flushTop = {marginTop: 0};

export function DailyEngagementSection({goTo}: {goTo: GoTo}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Daily Engagement</Text>
      <LinkRow
        route="GratitudeJournal"
        testID="profile-gratitude-journal-button"
        icon="heart-outline"
        iconColor="#2196F3"
        title="Gratitude Journal"
        description="Record up to 3 daily gratitudes"
        goTo={goTo}
      />
      <LinkRow
        route="CheckInStreak"
        testID="profile-check-in-streak-button"
        icon="flame-outline"
        iconColor="#FF9800"
        title="Daily Streak"
        description="Track your consecutive check-ins"
        goTo={goTo}
        style={flushTop}
      />
      <LinkRow
        route="StepTracker"
        testID="profile-step-tracker-button"
        icon="list-outline"
        iconColor="#7B1FA2"
        title="Step Work"
        description="Track your progress through the 12 steps"
        goTo={goTo}
        style={flushTop}
      />
    </View>
  );
}
