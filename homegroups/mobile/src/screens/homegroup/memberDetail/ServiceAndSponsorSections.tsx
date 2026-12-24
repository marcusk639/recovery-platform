import React from 'react';
import {View, Text} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {ServicePosition} from '../../../types';
import type {SponsorSettings} from '../../../types/sponsorship';
import {termText} from './memberDetailRules';
import {styles} from './styles';

/** The member's service positions in this group; hidden when there are none. */
export function ServicePositionsSection({
  positions,
}: {
  positions: ServicePosition[] | undefined;
}) {
  if (!(positions && positions.length > 0)) {
    return null;
  }
  return (
    <View style={styles.infoSection}>
      <View style={styles.sectionHeader}>
        <Text style={styles.infoLabel}>Service Positions</Text>
        <View style={styles.servicePositionsIconContainer}>
          <Icon name="badge-account" size={20} color="#2196F3" />
        </View>
      </View>
      <View style={styles.servicePositionsList}>
        {positions.map(position => (
          <View key={position.id} style={styles.servicePositionItem}>
            <View style={styles.servicePositionHeader}>
              <Text style={styles.servicePositionName}>{position.name}</Text>
              {position.description && (
                <Text style={styles.servicePositionDescription}>
                  {position.description}
                </Text>
              )}
            </View>
            {(position.termStartDate || position.termEndDate) && (
              <View style={styles.servicePositionTerm}>
                <Icon name="calendar" size={12} color="#757575" />
                <Text style={styles.servicePositionTermText}>
                  {termText(position)}
                </Text>
              </View>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

export function SponsorshipSection({
  sponsorSettings,
}: {
  sponsorSettings: SponsorSettings | undefined;
}) {
  return (
    <View style={styles.infoSection}>
      <Text style={styles.infoLabel}>Sponsorship Status</Text>

      {sponsorSettings?.isAvailable ? (
        <View style={styles.sponsorshipStatus}>
          <Icon
            name="account-check"
            size={20}
            color="#4CAF50"
            style={styles.sponsorshipIcon}
          />
          <View style={styles.sponsorshipInfo}>
            <Text style={styles.sponsorshipText}>Available to sponsor</Text>
            {sponsorSettings.bio && (
              <Text style={styles.sponsorshipDetail}>
                {sponsorSettings.bio}
              </Text>
            )}
          </View>
        </View>
      ) : (
        <Text style={styles.sponsorshipText}>Not available to sponsor</Text>
      )}
    </View>
  );
}
