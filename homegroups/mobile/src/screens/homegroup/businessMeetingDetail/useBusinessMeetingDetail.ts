import {useCallback, useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchBusinessMeetingById,
  selectAgendaItems,
  selectBusinessMeetingById,
  selectBusinessMeetingsStatus,
} from '../../../store/slices/businessMeetingsSlice';
import {selectGroupById} from '../../../store/slices/groupsSlice';
import {selectMembersByGroupId} from '../../../store/slices/membersSlice';
import {isGroupAdmin} from './meetingDetailRules';

/**
 * The meeting, its agenda and the group's members from the store, plus the
 * fetch behind pull-to-refresh and whether the signed-in user is an admin.
 */
export function useBusinessMeetingDetail(groupId: string, meetingId: string) {
  const dispatch = useAppDispatch();
  const meeting = useAppSelector(state =>
    selectBusinessMeetingById(state, meetingId),
  );
  const agendaItems = useAppSelector(state =>
    selectAgendaItems(state, meetingId),
  );
  const status = useAppSelector(selectBusinessMeetingsStatus);
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const members = useAppSelector(state =>
    selectMembersByGroupId(state, groupId),
  );

  const [refreshing, setRefreshing] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const loadMeeting = useCallback(() => {
    setRefreshing(true);
    dispatch(fetchBusinessMeetingById(meetingId))
      .unwrap()
      .catch(err => {
        if (err && err.name !== 'ConditionError') {
          Alert.alert(
            'Error',
            'Failed to load business meeting. Please try again later.',
          );
        }
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [dispatch, meetingId]);

  // Admin status is decided from the group as it stands when the meeting id
  // is set, not re-checked when the group changes later.
  useEffect(() => {
    loadMeeting();
    const currentUser = getAuth().currentUser;
    if (!currentUser) {
      return;
    }
    setIsAdmin(isGroupAdmin(group, currentUser.uid));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meetingId]);

  return {
    meeting,
    agendaItems,
    members,
    loading: status === 'loading',
    refreshing,
    isAdmin,
    loadMeeting,
  };
}
