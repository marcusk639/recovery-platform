import React from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {Meeting, MeetingInstance} from '../../../types';
import {sortMeetings} from './scheduleRules';
import {MeetingTemplateRow} from './MeetingTemplateRow';
import {MeetingInstanceRow} from './MeetingInstanceRow';

type Props = {
  showSpinner: boolean;
  meetings: Meeting[];
  instances: MeetingInstance[];
  isAdmin: boolean;
  onOpenCalendar: () => void;
  onShowDetails: (meeting: Meeting) => void;
  onShowQRCode: (meeting: Meeting) => void;
  onEditMeeting: (meeting: Meeting) => void;
  onEditInstance: (instance: MeetingInstance) => void;
  onAssignChair: (instance: MeetingInstance) => void;
};

/** Calendar shortcut, templates, upcoming instances, or the empty state. */
export function ScheduleList(props: Props) {
  const {meetings, instances, isAdmin} = props;
  if (props.showSpinner) {
    return (
      <ActivityIndicator size="large" color="#2196F3" style={styles.spinner} />
    );
  }

  const sortedMeetings = sortMeetings(meetings);

  return (
    <>
      <View style={styles.topSpacer} />
      {/* V2.2: Calendar view shortcut */}
      <TouchableOpacity
        style={styles.calendarButton}
        onPress={props.onOpenCalendar}
        testID="view-calendar-button">
        <Icon name="calendar-month" size={18} color="#2196F3" />
        <Text style={styles.calendarButtonText}>View Calendar</Text>
        <Icon name="chevron-right" size={18} color="#2196F3" />
      </TouchableOpacity>
      {sortedMeetings.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>Meeting Templates</Text>
          <FlatList
            data={sortedMeetings}
            renderItem={({item}) => (
              <MeetingTemplateRow
                meeting={item}
                isAdmin={isAdmin}
                onPress={props.onShowDetails}
                onShowQRCode={props.onShowQRCode}
                onEdit={props.onEditMeeting}
              />
            )}
            keyExtractor={(item: Meeting) => item.id ?? `no-id-${item.name}`}
            scrollEnabled={false}
            contentContainerStyle={styles.templateList}
          />
        </>
      )}
      {instances.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>Upcoming Meetings</Text>
          {instances.map(instance => (
            <View key={instance.instanceId}>
              <MeetingInstanceRow
                instance={instance}
                isAdmin={isAdmin}
                onEdit={props.onEditInstance}
                onAssignChair={props.onAssignChair}
              />
            </View>
          ))}
        </>
      )}
      {sortedMeetings.length === 0 && instances.length === 0 && (
        <View style={styles.emptyContainer}>
          <Icon
            name="calendar-clock"
            size={64}
            color="#BBDEFB"
            style={styles.emptyIcon}
          />
          <Text style={styles.emptyTitle}>No Meetings</Text>
          <Text style={styles.emptyText}>
            {isAdmin
              ? 'No meetings have been created yet. Press the button below to add meetings.'
              : 'No meetings have been set up yet. Check back later or contact a group admin.'}
          </Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  spinner: {marginTop: 50},
  topSpacer: {paddingVertical: 5},
  templateList: {paddingBottom: 10},
  calendarButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E3F2FD',
    marginHorizontal: 12,
    marginBottom: 8,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    gap: 8,
  },
  calendarButtonText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#2196F3',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#424242',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    marginTop: 16,
  },
  emptyIcon: {
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#212121',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#757575',
    textAlign: 'center',
    marginBottom: 16,
  },
});
