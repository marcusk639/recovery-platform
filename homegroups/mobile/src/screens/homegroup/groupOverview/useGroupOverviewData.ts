import {useCallback, useEffect, useMemo, useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchGroupById,
  selectGroupById,
  selectIsGroupMember,
} from '../../../store/slices/groupsSlice';
import {
  fetchAnnouncementsForGroup,
  selectAnnouncementsByGroupId,
} from '../../../store/slices/announcementsSlice';
import {
  fetchGroupMembers,
  fetchGroupMilestones,
  selectGroupMilestones,
  selectMembersByGroupId,
} from '../../../store/slices/membersSlice';
import {
  fetchGroupMeetings,
  fetchUpcomingMeetingInstances,
  selectAllMeetingInstances,
  selectGroupMeetingInstanceIds,
} from '../../../store/slices/meetingsSlice';
import {
  fetchGroupSponsorships,
  selectActiveSponsorship,
} from '../../../store/slices/sponsorshipSlice';
import {
  fetchPendingReportCount,
  selectPendingReportCount,
} from '../../../store/slices/reportsSlice';
import {
  fetchServicePositionsForGroup,
  selectMemberServicePositionsForGroup,
} from '../../../store/slices/servicePositionsSlice';
import {selectUnreadCount} from '../../../store/slices/chatSlice';
import {logger} from '../../../utils/logger';
import {upcomingInstances} from './groupOverviewRules';

function useGroupOverviewSelectors(groupId: string, uid: string) {
  const instanceIds = useAppSelector(state =>
    selectGroupMeetingInstanceIds(state, groupId),
  );
  const allInstances = useAppSelector(selectAllMeetingInstances);
  const instances = useMemo(
    () => upcomingInstances(instanceIds, allInstances),
    [instanceIds, allInstances],
  );
  return {
    instances,
    group: useAppSelector(state => selectGroupById(state, groupId)),
    announcements: useAppSelector(state =>
      selectAnnouncementsByGroupId(state, groupId),
    ),
    celebrations: useAppSelector(state =>
      selectGroupMilestones(state, groupId),
    ),
    activeSponsorship: useAppSelector(state =>
      selectActiveSponsorship(state, groupId),
    ),
    isMember: useAppSelector(state => selectIsGroupMember(state, groupId)),
    pendingReportCount: useAppSelector(state =>
      selectPendingReportCount(state, groupId),
    ),
    myServicePositions: useAppSelector(state =>
      selectMemberServicePositionsForGroup(state, groupId, uid),
    ),
    chatUnreadCount: useAppSelector(state => selectUnreadCount(state, groupId)),
    members: useAppSelector(state => selectMembersByGroupId(state, groupId)),
  };
}

export function useGroupOverviewData(groupId: string, uid: string) {
  const dispatch = useAppDispatch();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadGroupData = useCallback(async () => {
    setLoading(true);
    setRefreshing(true);
    try {
      await Promise.all([
        dispatch(fetchGroupById(groupId)).unwrap(),
        dispatch(fetchAnnouncementsForGroup({groupId})).unwrap(),
        dispatch(fetchGroupMembers(groupId)).unwrap(),
        dispatch(fetchGroupMeetings({groupId})).unwrap(),
        dispatch(fetchUpcomingMeetingInstances(groupId)).unwrap(),
        dispatch(fetchGroupMilestones({groupId})).unwrap(),
        dispatch(fetchGroupSponsorships(groupId)).unwrap(),
        dispatch(fetchPendingReportCount(groupId)).unwrap(),
        dispatch(fetchServicePositionsForGroup(groupId)).unwrap(),
      ]);
    } catch (error: unknown) {
      // A ConditionError means a thunk skipped because the data is cached.
      if ((error as {name?: string})?.name === 'ConditionError') {
        logger.debug('Group data already cached, skipping fetch');
        return;
      }
      logger.error('Loading group data', error);
      Alert.alert(
        'Error',
        'Failed to load group data. Please try again later.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [groupId, dispatch]);

  useEffect(() => {
    loadGroupData();
  }, [loadGroupData]);

  return {
    ...useGroupOverviewSelectors(groupId, uid),
    loading,
    refreshing,
    loadGroupData,
  };
}
