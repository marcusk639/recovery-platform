import {useEffect} from 'react';
import {Alert} from 'react-native';
import type {FirebaseAuthTypes} from '@react-native-firebase/auth';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchGroupById,
  selectGroupById,
  selectGroupsError,
  selectGroupsStatus,
} from '../../../store/slices/groupsSlice';
import {
  fetchGroupTransactions,
  selectGroupTransactions,
  selectTransactionsError,
  selectTransactionsStatus,
} from '../../../store/slices/transactionsSlice';
import {
  fetchTreasuryStats,
  selectTreasuryError,
  selectTreasuryStatsByGroupId,
  selectTreasuryStatus,
} from '../../../store/slices/treasurySlice';
import {fetchServicePositionsForGroup} from '../../../store/slices/servicePositionsSlice';
import {
  fetchAcceptedHandoffsForUser,
  fetchPendingHandoffsForUser,
} from '../../../store/slices/treasurerHandoffSlice';
import {
  firstError,
  shouldFetchStats,
  shouldFetchTransactions,
} from './treasuryRules';

/**
 * The group, its transactions and treasury stats, the loading flags, and the
 * fetches that keep them current. Any slice error is shown in an alert.
 */
export function useGroupTreasuryData(
  groupId: string,
  currentUser: FirebaseAuthTypes.User | null,
) {
  const dispatch = useAppDispatch();
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const transactions = useAppSelector(state =>
    selectGroupTransactions(state, groupId),
  );
  const treasuryStats = useAppSelector(state =>
    selectTreasuryStatsByGroupId(state, groupId),
  );
  const groupsStatus = useAppSelector(selectGroupsStatus);
  const groupsError = useAppSelector(selectGroupsError);
  const transactionsStatus = useAppSelector(selectTransactionsStatus);
  const transactionsError = useAppSelector(selectTransactionsError);
  const treasuryStatus = useAppSelector(selectTreasuryStatus);
  const treasuryError = useAppSelector(selectTreasuryError);

  const refreshing =
    transactionsStatus === 'loading' || treasuryStatus === 'loading';
  const isLoading =
    groupsStatus === 'loading' || refreshing || !group || !treasuryStats;

  // Only fetches what is missing or never loaded, so a pull with data in
  // hand dispatches nothing.
  const loadTreasuryData = () => {
    if (shouldFetchTransactions(transactions.length, transactionsStatus)) {
      dispatch(fetchGroupTransactions({groupId}));
    }
    if (shouldFetchStats(!!treasuryStats, treasuryStatus)) {
      dispatch(fetchTreasuryStats(groupId));
    }
  };

  const loadGroupData = () => {
    if (!currentUser) {
      Alert.alert('Error', 'You must be logged in to view treasury');
      return;
    }
    if (!group || groupsStatus === 'idle') {
      dispatch(fetchGroupById(groupId));
    }
    dispatch(fetchServicePositionsForGroup(groupId));
    loadTreasuryData();
  };

  useEffect(() => {
    loadGroupData();
    if (currentUser?.uid) {
      dispatch(fetchPendingHandoffsForUser(currentUser.uid));
      dispatch(fetchAcceptedHandoffsForUser(currentUser.uid));
    }
    // Runs once per group and user, like the screen always has.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, currentUser?.uid]);

  useEffect(() => {
    const error = firstError(groupsError, transactionsError, treasuryError);
    if (error) {
      Alert.alert('Error', error);
    }
  }, [groupsError, transactionsError, treasuryError]);

  const refetchTransactions = () => {
    dispatch(fetchGroupTransactions({groupId}));
  };

  return {
    group,
    transactions,
    treasuryStats,
    isLoading,
    refreshing,
    onRefresh: loadTreasuryData,
    refetchTransactions,
  };
}
