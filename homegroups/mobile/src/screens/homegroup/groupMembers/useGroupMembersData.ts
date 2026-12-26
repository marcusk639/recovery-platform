import {useState, useEffect, useMemo} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchGroupMembers,
  selectMembersByGroupId,
  selectMembersStatus,
  selectMembersError,
} from '../../../store/slices/membersSlice';
import {
  selectGroupById,
  selectGroupsStatus,
} from '../../../store/slices/groupsSlice';
import {
  fetchServicePositionsForGroup,
  selectServicePositionsForGroup,
} from '../../../store/slices/servicePositionsSlice';
import {buildMemberPositions} from './groupMembersRules';

/**
 * The group's members, group and service positions from the store, the
 * mount and pull-to-refresh fetches, the signed-in user's admin flag and the
 * group name, and the members error alert.
 */
export function useGroupMembersData(groupId: string) {
  const dispatch = useAppDispatch();

  // Get data from Redux store
  const members = useAppSelector(state =>
    selectMembersByGroupId(state, groupId),
  );
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const membersStatus = useAppSelector(selectMembersStatus);
  const membersError = useAppSelector(selectMembersError);
  const groupsStatus = useAppSelector(selectGroupsStatus);

  const loading = membersStatus === 'loading' || groupsStatus === 'loading';
  const [refreshing, setRefreshing] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [groupName, setGroupName] = useState('');
  const servicePositions = useAppSelector(state =>
    selectServicePositionsForGroup(state, groupId),
  );
  const memberPositions = useMemo(
    () => buildMemberPositions(members, servicePositions),
    // groupId kept as a dependency, as before the split.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [servicePositions, members, groupId],
  );

  const loadData = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        dispatch(fetchGroupMembers(groupId)).unwrap(),
        dispatch(fetchServicePositionsForGroup(groupId)).unwrap(),
      ]);
    } catch {
      // Error is already handled in the useEffect above
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
    // Keyed on dispatch and groupId only, as before the split.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dispatch, groupId]);

  // Update group name when group data is loaded
  useEffect(() => {
    if (group) {
      setGroupName(group.name);

      // Check if current user is admin
      const currentUser = getAuth().currentUser;
      if (currentUser) {
        setIsAdmin(group.admins?.includes(currentUser.uid) || false);
      }
    }
  }, [group]);

  // Show errors from Redux
  useEffect(() => {
    if (membersError) {
      Alert.alert('Error', membersError);
    }
  }, [membersError]);

  return {
    members,
    loading,
    refreshing,
    loadData,
    memberPositions,
    isAdmin,
    groupName,
  };
}
