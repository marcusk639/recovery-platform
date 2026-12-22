import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Meeting} from '../../../types';
import {
  formatMeetingTime,
  stepBadgeNumber,
  templateLocation,
} from './scheduleRules';
import {rowStyles} from './rowStyles';

const HIT_SLOP = {top: 10, bottom: 10, left: 10, right: 10};

type Props = {
  meeting: Meeting;
  isAdmin: boolean;
  onPress: (meeting: Meeting) => void;
  onShowQRCode: (meeting: Meeting) => void;
  onEdit: (meeting: Meeting) => void;
};

/** One recurring meeting template; admins also get QR and Edit buttons. */
export function MeetingTemplateRow({
  meeting,
  isAdmin,
  onPress,
  onShowQRCode,
  onEdit,
}: Props) {
  // V3.5: Step study badge
  const stepBadgeNum = stepBadgeNumber(meeting);

  return (
    <TouchableOpacity
      style={styles.meetingItemContainer}
      onPress={() => onPress(meeting)}
      // accessible={false} so iOS does not flatten this row into one accessibility element —
      // that would absorb the nested QR-button's testID and hide it from E2E. The row's own
      // testID (accessibilityIdentifier) and onPress still work.
      accessible={false}
      testID={`meeting-item-${meeting.id}`}>
      <View style={rowStyles.dateTimeContainer}>
        <Text style={rowStyles.dayText}>
          {meeting.day ? meeting.day.toUpperCase() : 'TBD'}
        </Text>
        <Text style={rowStyles.timeText}>
          {formatMeetingTime(meeting.time)}
        </Text>
      </View>
      <View style={rowStyles.detailsContainer}>
        <View style={styles.nameLine}>
          <Text style={rowStyles.meetingName}>{meeting.name}</Text>
          {stepBadgeNum ? (
            <View style={styles.stepBadge}>
              <Text style={styles.stepBadgeText}>Step {stepBadgeNum}</Text>
            </View>
          ) : null}
        </View>
        <Text style={rowStyles.locationText}>{templateLocation(meeting)}</Text>
      </View>
      {isAdmin && (
        <View style={styles.meetingRowActions}>
          <TouchableOpacity
            style={styles.qrButton}
            testID={`meeting-qr-button-${meeting.id}`}
            onPress={() => onShowQRCode(meeting)}
            hitSlop={HIT_SLOP}
            accessibilityLabel="Show QR code"
            accessibilityHint="Double tap to show QR check-in code for this meeting">
            <Icon name="qrcode" size={20} color="#2196F3" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.editButton}
            onPress={() => onEdit(meeting)}
            hitSlop={HIT_SLOP}
            accessibilityLabel="Edit meeting"
            accessibilityHint="Double tap to edit this meeting">
            <View style={styles.editButtonContent}>
              <Icon
                name="pencil-outline"
                size={20}
                color={styles.editButtonText.color}
              />
              <Text style={styles.editButtonLabel}>Edit</Text>
            </View>
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  nameLine: {flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap'},
  meetingItemContainer: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    marginHorizontal: 12,
    marginBottom: 10,
    borderRadius: 8,
    padding: 12,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 1},
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
    alignItems: 'center',
  },
  // V3.5: Step study badge
  stepBadge: {
    backgroundColor: '#EDE7F6',
    borderRadius: 4,
    paddingVertical: 2,
    paddingHorizontal: 6,
    marginLeft: 6,
    marginBottom: 4,
  },
  stepBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#7B1FA2',
  },
  meetingRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginLeft: 8,
  },
  qrButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    borderRadius: 18,
  },
  editButton: {
    padding: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  editButtonText: {
    color: '#2196F3',
  },
  editButtonLabel: {
    color: '#2196F3',
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 4,
  },
});
