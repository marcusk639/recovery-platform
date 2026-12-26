import {useState, useEffect, useCallback} from 'react';
import {Alert} from 'react-native';
import type {User} from '@react-native-firebase/auth';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {logger} from '../../../utils/logger';
import {EMPTY_DATA, MilestonesData} from './groupMilestonesRules';

/** Loads the group's milestones and whether the viewer administers the group. */
export function useMilestonesData(groupId: string, currentUser: User | null) {
  const [data, setData] = useState<MilestonesData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);

  const loadData = useCallback(async () => {
    setRefreshing(true);
    try {
      const getMilestones = httpsCallable(getFunctions(), 'getMilestones');
      const result = await getMilestones({groupId});
      setData(result.data as MilestonesData);
    } catch (error: any) {
      logger.error('Error loading milestones', error);
      Alert.alert('Error', 'Failed to load milestones.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [groupId]);

  // Detect admin status using Firebase Auth token
  const checkAdminStatus = useCallback(async () => {
    if (!currentUser) return;
    try {
      const token = await currentUser.getIdTokenResult(true);
      const adminGroups: string[] =
        (token.claims.adminGroups as string[] | undefined) || [];
      setIsAdmin(adminGroups.includes(groupId));
    } catch {
      setIsAdmin(false);
    }
  }, [currentUser, groupId]);

  useEffect(() => {
    Promise.all([loadData(), checkAdminStatus()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  return {data, loading, refreshing, isAdmin, loadData};
}
