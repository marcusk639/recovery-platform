import {useCallback, useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchGroupById,
  selectGroupById,
} from '../../../store/slices/groupsSlice';
import {
  fetchGroupMeetings,
  fetchUpcomingMeetingInstances,
  selectAllMeetingInstances,
  selectGroupMeetingInstanceIds,
  selectGroupMeetings,
  selectMeetingsStatus,
} from '../../../store/slices/meetingsSlice';
import {logger} from '../../../utils/logger';
import {instancesForGroup, isSkippedFetch} from './scheduleRules';

/**
 * The group, its meeting templates and upcoming instances, loaded on mount.
 * Fetches run one after another and stop at the first failure.
 */
export function useScheduleData(groupId: string) {
  const dispatch = useAppDispatch();
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const meetings = useAppSelector(state => selectGroupMeetings(state, groupId));
  const meetingsStatus = useAppSelector(selectMeetingsStatus);
  const instanceIds = useAppSelector(state =>
    selectGroupMeetingInstanceIds(state, groupId),
  );
  const allInstances = useAppSelector(state =>
    selectAllMeetingInstances(state),
  );
  const instances = instancesForGroup(instanceIds, allInstances);

  const [refreshing, setRefreshing] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const loadScheduleData = useCallback(
    async (force = false) => {
      setIsLoading(true);
      setRefreshing(true);
      try {
        await dispatch(fetchGroupMeetings({groupId, force})).unwrap();
        await dispatch(fetchUpcomingMeetingInstances(groupId)).unwrap();
        await dispatch(fetchGroupById(groupId)).unwrap();
      } catch (error: unknown) {
        logger.error('Loading group schedule data', error);
        if (!isSkippedFetch(error)) {
          Alert.alert(
            'Error',
            'Failed to load schedule data. Please try again later.',
          );
        }
      } finally {
        setIsLoading(false);
        setRefreshing(false);
      }
    },
    [groupId, dispatch],
  );

  useEffect(() => {
    loadScheduleData();
  }, [loadScheduleData]);

  return {
    group,
    meetings,
    meetingsStatus,
    instances,
    isLoading,
    refreshing,
    loadScheduleData,
  };
}
