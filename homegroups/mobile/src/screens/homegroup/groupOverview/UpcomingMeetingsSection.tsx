import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import moment from 'moment';
import type {MeetingInstance} from '../../../types';
import {shared} from './styles';

type Props = {
  instances: MeetingInstance[];
  canEdit: boolean;
  onViewSchedule: () => void;
  onEditInstance: (instanceId: string) => void;
};

function locationLabel(instance: MeetingInstance): string {
  if (instance.isOnline ?? false) {
    return 'Online Meeting';
  }
  return instance.locationName || instance.address || 'Location TBD';
}

type RowProps = {
  instance: MeetingInstance;
  canEdit: boolean;
  onEdit: (instanceId: string) => void;
};

function InstanceRow({instance, canEdit, onEdit}: RowProps) {
  return (
    <TouchableOpacity
      style={styles.item}
      testID={`group-overview-instance-${instance.instanceId}`}
      onPress={() => canEdit && onEdit(instance.instanceId)}
      disabled={!canEdit}>
      <View style={styles.time}>
        <Text style={styles.dateText}>
          {moment(instance.scheduledAt).format('ddd, MMM D')}
        </Text>
        <Text style={styles.timeText}>
          {moment(instance.scheduledAt).format('h:mm A')}
        </Text>
      </View>
      <View style={styles.content}>
        <Text style={styles.name}>{instance.name}</Text>
        <Text style={styles.location}>{locationLabel(instance)}</Text>
        <Text style={styles.format}>{instance.format || instance.type}</Text>
        {instance.chairpersonName && (
          <Text style={styles.chair}>Chair: {instance.chairpersonName}</Text>
        )}
        {instance.instanceNotice && (
          <View style={styles.notice}>
            <Icon
              name="information-outline"
              size={14}
              color="#FFA000"
              style={styles.noticeIcon}
            />
            <Text style={styles.noticeText}>{instance.instanceNotice}</Text>
          </View>
        )}
      </View>
    </TouchableOpacity>
  );
}

export function UpcomingMeetingsSection(props: Props) {
  const {instances, canEdit, onViewSchedule, onEditInstance} = props;
  return (
    <View style={shared.section} testID="group-upcoming-meetings-section">
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>Upcoming Meetings</Text>
        <TouchableOpacity
          onPress={onViewSchedule}
          testID="group-overview-view-schedule-button">
          <Text style={shared.seeAllText}>View Full Schedule</Text>
        </TouchableOpacity>
      </View>
      {instances.length > 0 ? (
        instances.map(instance => (
          <InstanceRow
            key={instance.instanceId}
            instance={instance}
            canEdit={canEdit}
            onEdit={onEditInstance}
          />
        ))
      ) : (
        <Text style={shared.emptyStateText} testID="group-overview-no-meetings">
          No upcoming meetings scheduled.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  item: {
    flexDirection: 'row',
    padding: 12,
    backgroundColor: '#F9F9F9',
    borderRadius: 8,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#2196F3',
  },
  time: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: 16,
    borderRightWidth: 1,
    borderRightColor: '#E0E0E0',
    minWidth: 100,
  },
  dateText: {
    fontSize: 13,
    color: '#757575',
    marginBottom: 4,
    textAlign: 'center',
  },
  timeText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
  },
  content: {
    flex: 1,
    paddingLeft: 16,
  },
  name: {
    fontSize: 16,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 4,
  },
  location: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 4,
  },
  format: {
    fontSize: 14,
    color: '#9E9E9E',
    marginBottom: 6,
  },
  chair: {
    fontSize: 13,
    color: '#2196F3',
    marginTop: 4,
    fontWeight: '500',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8E1',
    borderRadius: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginTop: 6,
    alignSelf: 'flex-start',
  },
  noticeIcon: {
    marginRight: 4,
  },
  noticeText: {
    fontSize: 12,
    color: '#FFA000',
    flexShrink: 1,
  },
});
