import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {SponsorViewMode} from './groupSponsorsRules';
import {styles} from './styles';

type ToggleProps = {
  viewMode: SponsorViewMode;
  onChange: (mode: SponsorViewMode) => void;
};

/** This Group / My Groups switch above the list. */
export function SponsorsViewToggle({viewMode, onChange}: ToggleProps) {
  return (
    <View style={styles.toggleContainer}>
      <TouchableOpacity
        style={[
          styles.toggleButton,
          viewMode === 'this_group' && styles.toggleButtonActive,
        ]}
        onPress={() => onChange('this_group')}>
        <Text
          style={[
            styles.toggleButtonText,
            viewMode === 'this_group' && styles.toggleButtonTextActive,
          ]}>
          This Group
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[
          styles.toggleButton,
          viewMode === 'my_groups' && styles.toggleButtonActive,
        ]}
        onPress={() => onChange('my_groups')}>
        <Text
          style={[
            styles.toggleButtonText,
            viewMode === 'my_groups' && styles.toggleButtonTextActive,
          ]}>
          My Groups
        </Text>
      </TouchableOpacity>
    </View>
  );
}

/** List header shown while the user already has a sponsor in this group. */
export function ActiveSponsorBanner() {
  return (
    <View style={styles.activeSponsorBanner}>
      <Icon name="information-outline" size={20} color="#1565C0" />
      <Text style={styles.activeSponsorBannerText}>
        You already have an active sponsor in this group. View your
        sponsorships from your Profile.
      </Text>
    </View>
  );
}

/** List body when nobody is available, worded per view mode. */
export function SponsorsEmptyState({viewMode}: {viewMode: SponsorViewMode}) {
  return (
    <View style={styles.emptyContainer} testID="sponsors-empty-state">
      <Icon name="account-heart-outline" size={64} color="#BDBDBD" />
      <Text style={styles.emptyText}>No sponsors available at this time</Text>
      <Text style={styles.emptySubtext}>
        {viewMode === 'my_groups'
          ? 'No available sponsors found across your groups'
          : 'Check back later or consider becoming a sponsor yourself'}
      </Text>
    </View>
  );
}
