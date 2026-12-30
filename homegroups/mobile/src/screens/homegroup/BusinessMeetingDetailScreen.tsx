import React, {useState} from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {RouteProp, useRoute} from '@react-navigation/native';
import type {GroupStackParamList} from '../../types/navigation';
import {
  INITIAL_EXPANDED_SECTIONS,
  memberName,
  toggleSection,
} from './businessMeetingDetail/meetingDetailRules';
import {useBusinessMeetingDetail} from './businessMeetingDetail/useBusinessMeetingDetail';
import {useMeetingActions} from './businessMeetingDetail/useMeetingActions';
import {useMinutesEditor} from './businessMeetingDetail/useMinutesEditor';
import {MeetingHeader} from './businessMeetingDetail/MeetingHeader';
import {MeetingRoles} from './businessMeetingDetail/MeetingRoles';
import {CollapsibleSection} from './businessMeetingDetail/CollapsibleSection';
import {AgendaList} from './businessMeetingDetail/AgendaList';
import {AttendanceList} from './businessMeetingDetail/AttendanceList';
import {MinutesContent} from './businessMeetingDetail/MinutesContent';
import {StatusActions} from './businessMeetingDetail/StatusActions';
import {MinutesModal} from './businessMeetingDetail/MinutesModal';

type BusinessMeetingDetailRoute = RouteProp<
  GroupStackParamList,
  'BusinessMeetingDetail'
>;

const BusinessMeetingDetailScreen: React.FC = () => {
  const route = useRoute<BusinessMeetingDetailRoute>();
  const {groupId, meetingId} = route.params;

  const {meeting, agendaItems, members, refreshing, isAdmin, loadMeeting} =
    useBusinessMeetingDetail(groupId, meetingId);
  const actions = useMeetingActions(route.params, meeting);
  const minutesEditor = useMinutesEditor(meetingId);
  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    new Set(INITIAL_EXPANDED_SECTIONS),
  );

  const sectionProps = (sectionKey: string) => ({
    expanded: expandedSections.has(sectionKey),
    onToggle: () =>
      setExpandedSections(toggleSection(expandedSections, sectionKey)),
  });

  if (!meeting) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={loadMeeting} />
      }
      testID={`business-meeting-detail-screen-${meetingId}`}>
      <MeetingHeader
        meeting={meeting}
        isAdmin={isAdmin}
        onEdit={actions.edit}
        onDelete={actions.confirmDelete}
      />

      <MeetingRoles
        chairName={memberName(members, meeting.chair)}
        secretaryName={memberName(members, meeting.secretary)}
      />

      <CollapsibleSection
        title={`Agenda (${agendaItems.length})`}
        {...sectionProps('agenda')}>
        <AgendaList
          items={agendaItems}
          isAdmin={isAdmin}
          onManage={actions.manageAgenda}
        />
      </CollapsibleSection>

      <CollapsibleSection
        title={`Attendance (${meeting.attendees?.length || 0})`}
        {...sectionProps('attendance')}>
        <AttendanceList
          members={members}
          attendees={meeting.attendees}
          isAdmin={isAdmin}
          onToggle={actions.toggleAttendance}
        />
      </CollapsibleSection>

      <CollapsibleSection title="Minutes" {...sectionProps('minutes')}>
        <MinutesContent
          meetingId={meetingId}
          minutes={meeting.minutes}
          isAdmin={isAdmin}
          onEdit={() => minutesEditor.open(meeting.minutes)}
          onOpenStructured={() => actions.openStructuredMinutes(meeting.date)}
        />
      </CollapsibleSection>

      {isAdmin && meeting.status !== 'cancelled' && (
        <StatusActions
          status={meeting.status}
          onChangeStatus={actions.changeStatus}
          onCancel={actions.confirmCancel}
        />
      )}

      <MinutesModal editor={minutesEditor} />

      <View style={styles.bottomSpacer} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  bottomSpacer: {
    height: 32,
  },
});

export default BusinessMeetingDetailScreen;
