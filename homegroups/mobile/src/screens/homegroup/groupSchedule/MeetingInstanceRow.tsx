import React from 'react';
import {
  GestureResponderEvent,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import moment from 'moment';
import type {MeetingInstance} from '../../../types';
import {hasOverrides, instanceLocation} from './scheduleRules';
import {rowStyles} from './rowStyles';

const HIT_SLOP = {top: 10, bottom: 10, left: 10, right: 10};

type Props = {
  instance: MeetingInstance;
  isAdmin: boolean;
  onEdit: (instance: MeetingInstance) => void;
  onAssignChair: (instance: MeetingInstance) => void;
};

/** One upcoming dated meeting; admins also get assign-chair and edit. */
export function MeetingInstanceRow({
  instance,
  isAdmin,
  onEdit,
  onAssignChair,
}: Props) {
  // Both buttons stop the press reaching the row. They expect a real event.
  const stopThen =
    (action: (i: MeetingInstance) => void) => (e: GestureResponderEvent) => {
      e.stopPropagation();
      action(instance);
    };

  return (
    <TouchableOpacity
      style={[
        styles.instanceItemContainer,
        instance.isCancelled && styles.cancelledItem,
      ]}
      onPress={() => {
        onEdit(instance);
      }}
      testID={`instance-item-${instance.instanceId}`}>
      <View style={rowStyles.dateTimeContainer}>
        <Text style={rowStyles.dayText}>
          {moment(instance.scheduledAt).format('MMM D')}
        </Text>
        <Text style={rowStyles.timeText}>
          {moment(instance.scheduledAt).format('h:mm A')}
        </Text>
        {hasOverrides(instance) && (
          <Icon
            name="alert-circle"
            size={12}
            color="#FFA000"
            style={styles.overrideIcon}
          />
        )}
      </View>
      <View style={rowStyles.detailsContainer}>
        <Text style={rowStyles.meetingName}>{instance.name}</Text>
        <Text style={rowStyles.locationText}>{instanceLocation(instance)}</Text>
        {instance.chairpersonName && (
          <Text style={styles.chairpersonText}>
            Chair: {instance.chairpersonName}
          </Text>
        )}
        {instance.isCancelled && (
          <View style={[styles.noticeContainer, styles.cancelledNotice]}>
            <Icon name="cancel" size={14} color="#D32F2F" />
            <Text style={[styles.noticeText, styles.cancelledNoticeText]}>
              Cancelled
            </Text>
          </View>
        )}
        {instance.instanceNotice && !instance.isCancelled && (
          <View style={styles.noticeContainer}>
            <Icon name="information" size={14} color="#FFA000" />
            <Text style={styles.noticeText}>{instance.instanceNotice}</Text>
          </View>
        )}
      </View>
      {isAdmin && (
        <View style={styles.adminActionsContainer}>
          <TouchableOpacity
            style={styles.adminActionButton}
            onPress={stopThen(onAssignChair)}
            hitSlop={HIT_SLOP}
            accessibilityLabel="Assign chairperson"
            accessibilityHint="Double tap to assign a chairperson for this meeting">
            <Icon name="account-tie" size={18} color="#2196F3" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.adminActionButton}
            onPress={stopThen(onEdit)}
            hitSlop={HIT_SLOP}
            accessibilityLabel="Edit instance"
            accessibilityHint="Double tap to edit this meeting instance">
            <Icon name="pencil-outline" size={18} color="#757575" />
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  overrideIcon: {marginTop: 4},
  instanceItemContainer: {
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
  cancelledItem: {
    backgroundColor: '#FFF0F0', // Lighter red for cancelled
    opacity: 0.7,
  },
  chairpersonText: {
    fontSize: 13,
    color: '#2196F3',
    marginTop: 4,
    fontWeight: '500',
  },
  noticeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8E1',
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  noticeText: {
    fontSize: 12,
    color: '#FFA000',
    flexShrink: 1,
  },
  cancelledNotice: {
    backgroundColor: '#FFEBEE',
  },
  cancelledNoticeText: {
    color: '#D32F2F',
  },
  adminActionsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  adminActionButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 18,
  },
});
