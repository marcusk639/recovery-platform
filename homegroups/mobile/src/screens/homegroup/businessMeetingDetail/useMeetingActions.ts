import {Alert} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';
import {useAppDispatch} from '../../../store';
import {
  deleteBusinessMeeting,
  updateAttendees,
  updateMeetingStatus,
} from '../../../store/slices/businessMeetingsSlice';
import type {BusinessMeeting} from '../../../types/domain/business-meeting';
import {
  meetingDateMillis,
  statusLabel,
  toggleAttendee,
} from './meetingDetailRules';

type RouteIds = {groupId: string; groupName: string; meetingId: string};

/** What an admin (and, for structured minutes, anyone) can do from the screen. */
export function useMeetingActions(
  {groupId, groupName, meetingId}: RouteIds,
  meeting: BusinessMeeting | undefined,
) {
  const navigation = useNavigation<StackNavigationProp<GroupStackParamList>>();
  const dispatch = useAppDispatch();

  const changeStatus = async (newStatus: BusinessMeeting['status']) => {
    try {
      await dispatch(
        updateMeetingStatus({meetingId, status: newStatus}),
      ).unwrap();
      Alert.alert(
        'Success',
        `Meeting status updated to ${statusLabel(newStatus)}`,
      );
    } catch {
      Alert.alert('Error', 'Failed to update meeting status');
    }
  };

  const confirmCancel = () =>
    Alert.alert(
      'Cancel Meeting',
      'Are you sure you want to cancel this meeting?',
      [
        {text: 'No', style: 'cancel'},
        {text: 'Yes', onPress: () => changeStatus('cancelled')},
      ],
    );

  const toggleAttendance = async (userId: string) => {
    if (!meeting) {
      return;
    }
    const attendees = toggleAttendee(meeting.attendees, userId);
    try {
      await dispatch(updateAttendees({meetingId, attendees})).unwrap();
    } catch {
      Alert.alert('Error', 'Failed to update attendance');
    }
  };

  const deleteMeeting = async () => {
    try {
      await dispatch(deleteBusinessMeeting({groupId, meetingId})).unwrap();
      navigation.goBack();
      Alert.alert('Success', 'Business meeting deleted');
    } catch {
      Alert.alert('Error', 'Failed to delete meeting');
    }
  };

  const confirmDelete = () =>
    Alert.alert(
      'Delete Meeting',
      'Are you sure you want to delete this business meeting? This action cannot be undone.',
      [
        {text: 'Cancel', style: 'cancel'},
        {text: 'Delete', style: 'destructive', onPress: deleteMeeting},
      ],
    );

  const edit = () =>
    navigation.navigate('CreateEditBusinessMeeting', {
      groupId,
      groupName,
      meetingId,
    });

  const manageAgenda = () =>
    navigation.navigate('ManageAgenda', {groupId, groupName, meetingId});

  const openStructuredMinutes = (date: Date) =>
    navigation.navigate('MeetingMinutes', {
      groupId,
      groupName,
      businessMeetingId: meetingId,
      meetingDate: meetingDateMillis(date),
    });

  return {
    changeStatus,
    confirmCancel,
    toggleAttendance,
    confirmDelete,
    edit,
    manageAgenda,
    openStructuredMinutes,
  };
}
