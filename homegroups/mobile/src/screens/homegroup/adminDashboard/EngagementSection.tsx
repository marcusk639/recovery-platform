import React from 'react';
import {View, Text, ActivityIndicator} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {EngagementMetrics} from '../../../store/slices/dashboardSlice';
import {styles, engagementStyles} from './styles';

const ProgressBar: React.FC<{
  percentage: number;
  label: string;
  fraction: string;
}> = ({percentage, label, fraction}) => (
  <View style={engagementStyles.progressRow}>
    <Text style={engagementStyles.progressLabel}>{label}</Text>
    <View style={engagementStyles.progressTrack}>
      <View
        style={[
          engagementStyles.progressFill,
          {width: `${Math.min(percentage, 100)}%`},
        ]}
      />
    </View>
    <Text style={engagementStyles.progressFraction}>{fraction}</Text>
  </View>
);

type Props = {
  engagementLoading: boolean;
  engagementMetrics: EngagementMetrics | null;
};

/** The Member Engagement card: a bar per activity window. */
export function EngagementSection({
  engagementLoading,
  engagementMetrics,
}: Props) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <Icon name="account-heart" size={20} color="#E91E63" />
        <Text style={styles.sectionTitle}>Member Engagement</Text>
      </View>
      {engagementLoading ? (
        <ActivityIndicator size="small" color="#E91E63" />
      ) : engagementMetrics ? (
        <>
          {engagementMetrics.windows.map(window => (
            <ProgressBar
              key={window.windowDays}
              label={`Last ${window.windowDays} days`}
              percentage={window.percentage}
              fraction={`${window.activeCount} / ${window.totalMembers} members (${window.percentage}%)`}
            />
          ))}
          <Text style={engagementStyles.engagementSubtext}>
            Based on app activity. Tap 'Group Health' for trend charts.
          </Text>
          {engagementMetrics.dataAvailabilityNote && (
            <Text style={engagementStyles.availabilityNote}>
              {engagementMetrics.dataAvailabilityNote}
            </Text>
          )}
        </>
      ) : (
        <Text style={styles.emptyText}>Engagement data unavailable</Text>
      )}
    </View>
  );
}
