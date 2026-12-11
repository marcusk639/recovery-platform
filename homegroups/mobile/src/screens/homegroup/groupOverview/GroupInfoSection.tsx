import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {HomeGroup} from '../../../types';
import {formatShortDate} from './groupOverviewRules';
import {shared} from './styles';

type Props = {
  group: HomeGroup;
  showClaimButton: boolean;
  onClaim: () => void;
};

function locationLine(group: HomeGroup): string | null {
  if (group.city || group.state || group.zip) {
    const cityState = [group.city, group.state].filter(Boolean).join(', ');
    return `${cityState}${group.zip ? ` ${group.zip}` : ''}`;
  }
  return group.location || null;
}

export function GroupInfoSection({group, showClaimButton, onClaim}: Props) {
  const location = locationLine(group);
  const founded = group.foundedDate
    ? formatShortDate(new Date(group.foundedDate))
    : 'Recently';

  return (
    <View
      style={[shared.section, !showClaimButton && styles.flushBottom]}
      testID="group-info-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Group Information</Text>
      </View>

      <View style={styles.info}>
        <Text style={styles.typeText}>{group.type || '12 Step'} Group</Text>
        {location ? (
          <View style={styles.location}>
            <Icon name="map-marker" size={16} color="#757575" />
            <Text style={styles.locationText}>{location}</Text>
          </View>
        ) : null}
        <Text style={styles.memberCount}>
          {group.memberCount} Members • Founded {founded}
        </Text>
        <Text
          style={[styles.description, showClaimButton && styles.spaceBelow]}>
          {group.description}
        </Text>
      </View>

      {showClaimButton && (
        <TouchableOpacity
          style={styles.claimButton}
          onPress={onClaim}
          testID="group-overview-claim-button">
          <Text style={styles.claimButtonText}>
            Is this your group? Request admin access
          </Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flushBottom: {
    paddingBottom: 0,
  },
  info: {
    marginBottom: 12,
  },
  typeText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  locationText: {
    fontSize: 16,
    color: '#424242',
    marginLeft: 4,
  },
  memberCount: {
    fontSize: 14,
    color: '#9E9E9E',
    marginBottom: 12,
  },
  description: {
    fontSize: 14,
    color: '#757575',
    lineHeight: 20,
  },
  spaceBelow: {
    marginBottom: 16,
  },
  claimButton: {
    backgroundColor: '#E3F2FD',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: 'center',
    marginTop: 0,
  },
  claimButtonText: {
    color: '#2196F3',
    fontWeight: '600',
    fontSize: 14,
  },
});
