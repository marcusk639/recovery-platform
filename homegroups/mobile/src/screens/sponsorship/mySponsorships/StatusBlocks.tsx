import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

/** Shown when I have no sponsorships and no pending requests either way. */
export function SponsorshipsEmptyState() {
  return (
    <View style={styles.emptyContainer} testID="my-sponsorships-empty">
      <Icon name="account-heart-outline" size={80} color="#BDBDBD" />
      <Text style={styles.emptyTitle}>No Sponsorships Yet</Text>
      <Text style={styles.emptyText}>
        You don't have any active sponsorships or pending requests.
      </Text>
      <Text style={styles.emptySubtext}>
        To find a sponsor, visit a group and check the Sponsors section.
        {'\n'}
        To become a sponsor, enable "Available to sponsor" in your Profile
        settings.
      </Text>
    </View>
  );
}

/** Sponsor Availability Status, from my sponsorSettings. */
export function SponsorAvailability({isAvailable}: {isAvailable?: boolean}) {
  return (
    <View style={styles.availabilitySection}>
      <View style={styles.availabilityContent}>
        <Icon
          name={isAvailable ? 'check-circle' : 'circle-outline'}
          size={20}
          color={isAvailable ? '#4CAF50' : '#9E9E9E'}
        />
        <Text style={styles.availabilityText}>
          {isAvailable
            ? 'You are available to sponsor others'
            : 'You are not currently available to sponsor'}
        </Text>
      </View>
      <Text style={styles.availabilityHint}>
        Change this in your Profile settings
      </Text>
    </View>
  );
}
