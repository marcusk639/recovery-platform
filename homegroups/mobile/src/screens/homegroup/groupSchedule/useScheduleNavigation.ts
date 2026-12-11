import {useCallback} from 'react';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';
import type {Meeting, MeetingInstance} from '../../../types';

type Navigation = StackNavigationProp<GroupStackParamList, 'GroupSchedule'>;

/** Every screen the schedule opens, with the params each one gets. */
export function useScheduleNavigation(groupId: string, groupName: string) {
  const navigation = useNavigation<Navigation>();

  const openCalendar = useCallback(
    () => navigation.navigate('GroupCalendar', {groupId, groupName}),
    [navigation, groupId, groupName],
  );

  const openQRCode = (meeting: Meeting) =>
    navigation.navigate('MeetingQRCode', {
      groupId,
      meetingId: meeting.id ?? '',
      meetingName: meeting.name,
    });

  const editInstance = (instance: MeetingInstance) =>
    navigation.navigate('EditMeetingInstance', {
      groupId,
      groupName,
      instanceId: instance.instanceId,
    });

  const assignChair = (instance: MeetingInstance) =>
    navigation.navigate('AssignChairperson', {
      groupId,
      groupName,
      instanceId: instance.instanceId,
      currentChairpersonId: instance.chairpersonId,
      scheduledAt: instance.scheduledAt.getTime(),
    });

  return {navigation, openCalendar, openQRCode, editInstance, assignChair};
}
