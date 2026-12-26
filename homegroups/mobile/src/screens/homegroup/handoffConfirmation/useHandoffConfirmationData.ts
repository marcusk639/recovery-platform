import {useEffect} from 'react';
import {useAppDispatch, useAppSelector} from '../../../store';
import {
  fetchHandoffById,
  selectHandoffById,
  selectHandoffStatus,
} from '../../../store/slices/treasurerHandoffSlice';
import {
  fetchTreasuryStats,
  selectTreasuryStatsByGroupId,
} from '../../../store/slices/treasurySlice';
import {selectGroupById} from '../../../store/slices/groupsSlice';
import {balanceChangeSince} from './handoffConfirmationRules';

/**
 * The handoff, the group's treasury stats and the group, fetched on mount
 * and again when the group or handoff id changes.
 */
export function useHandoffConfirmationData(groupId: string, handoffId: string) {
  const dispatch = useAppDispatch();

  const handoff = useAppSelector(state => selectHandoffById(state, handoffId));
  const status = useAppSelector(selectHandoffStatus);
  const currentStats = useAppSelector(state =>
    selectTreasuryStatsByGroupId(state, groupId),
  );
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const isLoading = status === 'loading' && !handoff;

  useEffect(() => {
    dispatch(fetchHandoffById({groupId, handoffId}));
    dispatch(fetchTreasuryStats(groupId));
  }, [dispatch, groupId, handoffId]);

  const balanceChange = balanceChangeSince(currentStats, handoff);

  return {handoff, currentStats, group, isLoading, balanceChange};
}
