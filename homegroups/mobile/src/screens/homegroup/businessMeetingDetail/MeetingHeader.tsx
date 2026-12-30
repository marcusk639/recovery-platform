import React from 'react';
import {Linking, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {BusinessMeeting} from '../../../types/domain/business-meeting';
import {
  formatMeetingDate,
  formatMeetingTime,
  statusColor,
  statusLabel,
} from './meetingDetailRules';

type Props = {
  meeting: BusinessMeeting;
  isAdmin: boolean;
  onEdit: () => void;
  onDelete: () => void;
};

/** Status badge, admin edit and delete buttons, date, time and location. */
export function MeetingHeader({meeting, isAdmin, onEdit, onDelete}: Props) {
  return (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <View
          style={[
            styles.statusBadge,
            {backgroundColor: statusColor(meeting.status)},
          ]}>
          <Text style={styles.statusText}>{statusLabel(meeting.status)}</Text>
        </View>
        {isAdmin && (
          <View style={styles.headerActions}>
            <TouchableOpacity style={styles.headerButton} onPress={onEdit}>
              <Icon name="pencil" size={20} color="#2196F3" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.headerButton} onPress={onDelete}>
              <Icon name="delete" size={20} color="#F44336" />
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.dateTimeContainer}>
        <Icon name="calendar" size={24} color="#2196F3" />
        <Text style={styles.dateText}>{formatMeetingDate(meeting.date)}</Text>
      </View>

      <View style={styles.timeContainer}>
        <Icon name="clock-outline" size={20} color="#757575" />
        <Text style={styles.timeText}>
          {formatMeetingTime(meeting.startTime)}
          {meeting.endTime && ` - ${formatMeetingTime(meeting.endTime)}`}
        </Text>
      </View>

      <View style={styles.locationContainer}>
        <Icon
          name={meeting.isOnline ? 'video' : 'map-marker'}
          size={20}
          color="#757575"
        />
        <Text style={styles.locationText}>
          {meeting.isOnline ? 'Online Meeting' : meeting.location}
        </Text>
        {meeting.isOnline && meeting.onlineLink && (
          <TouchableOpacity
            style={styles.joinButton}
            onPress={() => Linking.openURL(meeting.onlineLink!)}>
            <Text style={styles.joinButtonText}>Join</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    marginBottom: 12,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  headerActions: {
    flexDirection: 'row',
  },
  headerButton: {
    padding: 8,
    marginLeft: 8,
  },
  dateTimeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  dateText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    marginLeft: 12,
  },
  timeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  timeText: {
    fontSize: 16,
    color: '#424242',
    marginLeft: 12,
  },
  locationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationText: {
    fontSize: 14,
    color: '#757575',
    marginLeft: 12,
    flex: 1,
  },
  joinButton: {
    backgroundColor: '#2196F3',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 16,
  },
  joinButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
  },
});
