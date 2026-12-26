import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {format} from 'date-fns';
import type {TreasurerHandoff} from '../../../types/domain/treasurer-handoff';
import {sectionStyles} from './styles';

/** The green "Ready to Complete" banner at the top of the summary. */
export function ReadyBanner({handoff}: {handoff: TreasurerHandoff}) {
  return (
    <View style={styles.successBanner}>
      <Icon name="check-circle" size={32} color="#4CAF50" />
      <View style={styles.successBannerText}>
        <Text style={styles.successTitle}>Ready to Complete</Text>
        <Text style={styles.successSubtitle}>
          {handoff.newTreasurerName} has accepted the treasurer role
        </Text>
      </View>
    </View>
  );
}

/** Initiated, Accepted and Complete steps, in local time. */
export function HandoffTimeline({handoff}: {handoff: TreasurerHandoff}) {
  return (
    <View style={sectionStyles.section}>
      <Text style={sectionStyles.sectionTitle}>Handoff Timeline</Text>
      <View style={styles.timeline}>
        <View style={styles.timelineItem}>
          <View style={[styles.timelineDot, styles.timelineDotComplete]} />
          <View style={styles.timelineContent}>
            <Text style={styles.timelineLabel}>Initiated</Text>
            <Text style={styles.timelineDate}>
              {format(new Date(handoff.createdAt), 'MMM d, yyyy h:mm a')}
            </Text>
          </View>
        </View>
        <View style={styles.timelineConnector} />
        <View style={styles.timelineItem}>
          <View style={[styles.timelineDot, styles.timelineDotComplete]} />
          <View style={styles.timelineContent}>
            <Text style={styles.timelineLabel}>Accepted</Text>
            <Text style={styles.timelineDate}>
              {handoff.acceptedAt
                ? format(new Date(handoff.acceptedAt), 'MMM d, yyyy h:mm a')
                : 'Pending'}
            </Text>
          </View>
        </View>
        <View style={styles.timelineConnector} />
        <View style={styles.timelineItem}>
          <View style={[styles.timelineDot, styles.timelineDotPending]} />
          <View style={styles.timelineContent}>
            <Text style={styles.timelineLabel}>Complete</Text>
            <Text style={styles.timelineDate}>Awaiting your confirmation</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E8F5E9',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#C8E6C9',
  },
  successBannerText: {
    marginLeft: 12,
    flex: 1,
  },
  successTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E7D32',
  },
  successSubtitle: {
    fontSize: 13,
    color: '#388E3C',
    marginTop: 2,
  },
  timeline: {
    paddingLeft: 8,
  },
  timelineItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
  },
  timelineDotComplete: {
    backgroundColor: '#4CAF50',
  },
  timelineDotPending: {
    backgroundColor: '#E0E0E0',
    borderWidth: 2,
    borderColor: '#1976D2',
  },
  timelineConnector: {
    width: 2,
    height: 24,
    backgroundColor: '#E0E0E0',
    marginLeft: 5,
    marginVertical: 4,
  },
  timelineContent: {
    marginLeft: 12,
    flex: 1,
  },
  timelineLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#212121',
  },
  timelineDate: {
    fontSize: 12,
    color: '#757575',
    marginTop: 2,
  },
});
