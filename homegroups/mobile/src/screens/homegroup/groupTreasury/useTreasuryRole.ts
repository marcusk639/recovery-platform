import {useEffect, useState} from 'react';
import type {HomeGroup} from '../../../types';
import {useAppSelector} from '../../../store';
import {
  selectIsTreasurerForGroup,
  selectServicePositionsByGroup,
} from '../../../store/slices/servicePositionsSlice';
import {selectMembersByGroupId} from '../../../store/slices/membersSlice';
import {
  canManageTreasury,
  findTreasurerPosition,
  firstAdminName,
  isLegacyTreasurer,
} from './treasuryRules';

/**
 * What the signed-in user may do here. A treasurer is the holder of the
 * Treasurer service position or, during migration, listed in the group's
 * legacy `treasurers` array; only a position holder can hand the role off.
 */
export function useTreasuryRole(
  groupId: string,
  group: HomeGroup | undefined,
  uid: string | undefined,
) {
  const isTreasurerFromPosition = useAppSelector(state =>
    selectIsTreasurerForGroup(state, groupId, uid || ''),
  );
  const servicePositions = useAppSelector(state =>
    selectServicePositionsByGroup(state, groupId),
  );
  const groupMembers = useAppSelector(state =>
    selectMembersByGroupId(state, groupId),
  );

  // Set after the group loads, as the screen always has; until then the
  // user is treated as a member.
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    if (group && uid) {
      setIsAdmin(group.admins.includes(uid));
    }
  }, [group]); // eslint-disable-line react-hooks/exhaustive-deps

  const isTreasurer = isTreasurerFromPosition || isLegacyTreasurer(group, uid);

  return {
    isAdmin,
    isTreasurer,
    canManage: canManageTreasury(isAdmin, isTreasurer),
    treasurerPosition: findTreasurerPosition(servicePositions, uid),
    firstAdminDisplayName: firstAdminName(group, groupMembers),
  };
}
