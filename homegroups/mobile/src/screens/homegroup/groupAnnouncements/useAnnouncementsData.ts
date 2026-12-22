import {useCallback, useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  deleteAnnouncement,
  fetchAnnouncementsForGroup,
  selectAnnouncementsByGroupId,
  selectAnnouncementsError,
  selectAnnouncementsStatus,
} from '../../../store/slices/announcementsSlice';
import {selectGroupById} from '../../../store/slices/groupsSlice';
import {logger} from '../../../utils/logger';
import {isGroupAdmin} from './announcementRules';

/**
 * Admin status is decided once per groupId, from the group as it is in the
 * store at that moment. A group that loads later does not change it.
 */
function useAdminStatus(groupId: string) {
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    try {
      const currentUser = getAuth().currentUser;
      if (!currentUser) {
        return;
      }
      setIsAdmin(isGroupAdmin(group, currentUser.uid));
    } catch (error) {
      logger.error('Checking announcements admin status', error);
    }
    // Keyed on groupId only, as before the split; see the doc comment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  return {group, isAdmin};
}

/** The group's announcements, the viewer's admin status and list actions. */
export function useAnnouncementsData(groupId: string) {
  const dispatch = useAppDispatch();
  const announcements = useAppSelector(state =>
    selectAnnouncementsByGroupId(state, groupId),
  );
  const status = useAppSelector(selectAnnouncementsStatus);
  const error = useAppSelector(selectAnnouncementsError);
  const [refreshing, setRefreshing] = useState(false);
  const {group, isAdmin} = useAdminStatus(groupId);

  const loadAnnouncements = useCallback(() => {
    setRefreshing(true);
    dispatch(fetchAnnouncementsForGroup({groupId, isAdmin}))
      .unwrap()
      .catch(loadError => {
        if (loadError && loadError.name !== 'ConditionError') {
          Alert.alert(
            'Error',
            'Failed to load announcements. Please try again later.',
          );
        }
      })
      .finally(() => {
        setRefreshing(false);
      });
  }, [dispatch, groupId, isAdmin]);

  // Runs again when isAdmin flips, so an admin fetches a second time.
  useEffect(() => {
    if (groupId) {
      loadAnnouncements();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadAnnouncements]);

  /** A fetch with no spinner and no error alert, after a multi-group post. */
  const refetch = () => {
    dispatch(fetchAnnouncementsForGroup({groupId, isAdmin}));
  };

  const handleDelete = async (announcementId: string) => {
    try {
      await dispatch(deleteAnnouncement({groupId, announcementId})).unwrap();
    } catch (deleteError) {
      logger.error('Deleting an announcement', deleteError);
      Alert.alert('Error', 'Failed to delete announcement. Please try again.');
    }
  };

  return {
    announcements,
    loading: status === 'loading',
    error,
    group,
    isAdmin,
    refreshing,
    loadAnnouncements,
    refetch,
    handleDelete,
  };
}
