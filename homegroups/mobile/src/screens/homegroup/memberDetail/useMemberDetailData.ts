import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {GroupModel} from '../../../models/GroupModel';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  selectMemberById,
  selectMembersStatus,
  selectMembersError,
  fetchGroupMembers,
} from '../../../store/slices/membersSlice';
import {
  fetchServicePositionsForGroup,
  selectMemberServicePositionsForGroup,
} from '../../../store/slices/servicePositionsSlice';
import {selectSponsorSettings} from '../../../store/slices/sponsorshipSlice';
import {logger} from '../../../utils/logger';

/**
 * The member, their service positions and sponsor settings from the store,
 * whether the signed-in user is a group admin, and the loading flag. Fetches
 * what is missing once per group and member, and alerts the members error.
 */
export function useMemberDetailData(groupId: string, memberId: string) {
  const dispatch = useAppDispatch();

  const member = useAppSelector(state => selectMemberById(state, memberId));
  const membersStatus = useAppSelector(selectMembersStatus);
  const membersError = useAppSelector(selectMembersError);
  const loading = membersStatus === 'loading';
  const servicePositions = useAppSelector(state =>
    selectMemberServicePositionsForGroup(state, groupId, memberId),
  );
  const sponsorSettings = useAppSelector(state =>
    selectSponsorSettings(state, memberId),
  );

  const [isCurrentUserAdmin, setIsCurrentUserAdmin] = useState(false);

  useEffect(() => {
    const loadData = async () => {
      try {
        // Fetch members if we don't have the member in the store
        if (!member) {
          dispatch(fetchGroupMembers(groupId)).unwrap();
        }

        if (!servicePositions) {
          dispatch(fetchServicePositionsForGroup(groupId)).unwrap();
        }

        // Check if current user is admin of this group
        const signedInUser = getAuth().currentUser;
        if (signedInUser) {
          const isUserAdmin = await GroupModel.isGroupAdmin(
            groupId,
            signedInUser.uid,
          );
          setIsCurrentUserAdmin(isUserAdmin);
        }
      } catch (error) {
        logger.error('Error loading member details', error);
      }
    };

    loadData();
    // Keyed on the ids only, as before the split: a store update must not
    // re-run the fetches or the admin lookup.
  }, [groupId, memberId, dispatch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show error from Redux
  useEffect(() => {
    if (membersError) {
      Alert.alert('Error', membersError);
    }
  }, [membersError]);

  return {
    member,
    loading,
    servicePositions,
    sponsorSettings,
    isCurrentUserAdmin,
  };
}
