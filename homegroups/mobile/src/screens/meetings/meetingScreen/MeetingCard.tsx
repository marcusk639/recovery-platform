import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import type {Location, Meeting} from '../../../types';
import {
  distanceText,
  formatAddress,
  formatDayAndTime,
  meetingCardTestID,
} from './meetingScreenRules';

type Props = {
  meeting: Meeting;
  /** Distance is measured from here (the device, never a chosen place). */
  from: Location | null;
  onPress: (meeting: Meeting) => void;
};

export function MeetingCard({meeting, from, onPress}: Props) {
  const distance = distanceText(meeting, from);
  return (
    <TouchableOpacity
      style={styles.meetingCard}
      onPress={() => onPress(meeting)}
      testID={meetingCardTestID(meeting)}>
      <View style={styles.meetingHeader}>
        <View style={styles.meetingTimeContainer}>
          <Text style={styles.meetingDay}>{formatDayAndTime(meeting)}</Text>
          {distance ? (
            <Text style={styles.meetingDistance}>{distance}</Text>
          ) : null}
        </View>
      </View>

      <View style={styles.meetingContent}>
        <Text style={styles.meetingName}>{meeting.name}</Text>
        <Text style={styles.meetingLocation}>{formatAddress(meeting)}</Text>
        <View style={styles.meetingTags}>
          <View style={styles.formatTag}>
            <Text style={styles.formatTagText}>{meeting.type}</Text>
          </View>
          {meeting.online && (
            <View style={[styles.formatTag, styles.onlineTag]}>
              <Text style={styles.formatTagText}>Online</Text>
            </View>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  meetingCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
    overflow: 'hidden',
  },
  meetingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  meetingTimeContainer: {
    flexShrink: 1,
    marginRight: 8,
  },
  meetingDay: {
    fontSize: 14,
    color: '#616161',
    marginBottom: 2,
    fontWeight: '500',
  },
  meetingDistance: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1976D2',
  },
  meetingContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 16,
  },
  meetingName: {
    fontSize: 17,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 6,
  },
  meetingLocation: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 10,
  },
  meetingTags: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  formatTag: {
    backgroundColor: '#E0E0E0',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginRight: 6,
  },
  onlineTag: {
    backgroundColor: '#E3F2FD',
  },
  formatTagText: {
    fontSize: 12,
    color: '#616161',
    fontWeight: '500',
  },
});
