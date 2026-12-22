import React from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {useRoute, RouteProp} from '@react-navigation/native';
import {getAuth} from '@react-native-firebase/auth';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import LoadingOverlay from '../../components/common/LoadingOverlay';
import MeetingModal from '../../components/meetings/MeetingModal';
import type {GroupStackParamList} from '../../types/navigation';
import {isGroupAdmin} from './groupSchedule/scheduleRules';
import {useScheduleData} from './groupSchedule/useScheduleData';
import {useMeetingSheets} from './groupSchedule/useMeetingSheets';
import {useScheduleNavigation} from './groupSchedule/useScheduleNavigation';
import {useScheduleHeader} from './groupSchedule/useScheduleHeader';
import {ScheduleList} from './groupSchedule/ScheduleList';
import {MeetingDetailsModal} from './groupSchedule/MeetingDetailsModal';

type GroupScheduleScreenRouteProp = RouteProp<
  GroupStackParamList,
  'GroupSchedule'
>;

const GroupScheduleScreen: React.FC = () => {
  const {groupId, groupName} = useRoute<GroupScheduleScreenRouteProp>().params;
  const currentUser = getAuth().currentUser;

  const data = useScheduleData(groupId);
  const isAdmin = isGroupAdmin(data.group, currentUser?.uid);
  const nav = useScheduleNavigation(groupId, groupName);
  useScheduleHeader(
    nav.navigation,
    groupId,
    groupName,
    isAdmin,
    nav.openCalendar,
  );
  const sheets = useMeetingSheets(groupId, data.loadScheduleData);

  return (
    <View style={styles.container}>
      {data.isLoading && <LoadingOverlay message="Loading schedule..." />}
      {sheets.isSubmitting && <LoadingOverlay message="Saving meeting..." />}

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={data.refreshing}
            onRefresh={data.loadScheduleData}
          />
        }>
        <ScheduleList
          showSpinner={data.isLoading && data.meetingsStatus === 'loading'}
          meetings={data.meetings}
          instances={data.instances}
          isAdmin={isAdmin}
          onOpenCalendar={nav.openCalendar}
          onShowDetails={sheets.showDetails}
          onShowQRCode={nav.openQRCode}
          onEditMeeting={sheets.openEditForm}
          onEditInstance={nav.editInstance}
          onAssignChair={nav.assignChair}
        />
      </ScrollView>

      {isAdmin && (
        <TouchableOpacity
          style={styles.addButton}
          onPress={sheets.openAddForm}
          activeOpacity={0.8}>
          <Icon name="plus" size={24} color="#FFFFFF" />
          <Text style={styles.addButtonText}>Add Meeting</Text>
        </TouchableOpacity>
      )}

      <MeetingModal
        formContainerStyle={styles.formContainer}
        visible={sheets.isModalVisible}
        onClose={sheets.closeForm}
        onSubmit={sheets.submitForm}
        initialMeeting={sheets.selectedMeeting || undefined}
        errors={sheets.errors}
      />

      <MeetingDetailsModal
        meeting={sheets.selectedMeeting}
        visible={sheets.meetingDetailsVisible}
        onClose={sheets.closeDetails}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  scrollContent: {flexGrow: 1},
  formContainer: {backgroundColor: 'white'},
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  addButton: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    backgroundColor: '#2196F3',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 28,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 2},
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  addButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
});

export default GroupScheduleScreen;
