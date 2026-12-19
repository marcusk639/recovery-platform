import { useCallback, useMemo } from 'react';
import { auth } from '../../firebase-setup';
import { useOfficers } from '../state/queries/oxfordQueries';
import { useHouseMoneyAccess } from '../state/queries/houseTierQueries';
import { seatsOnly, termEnded } from '../services/oxford/officerSeats';
import { FinancialRecord } from '../entities/oxford/FinancialRecord';

export type TreasuryRole = 'comptroller' | 'treasurer' | 'president' | 'admin' | 'member';

type Authors = Pick<FinancialRecord, 'submittedBy' | 'lastEditedBy'>;

/**
 * What the treasury screens offer, mirroring the financial-records rules
 * exactly (D27, owner decision OD-10, 2026-12-18):
 * - canCreate (keep the books): an owner or manager (the house money tier,
 *   callerRank >= 2), or the comptroller, treasurer or president seat;
 * - canApprove: an owner or manager, or the treasurer or president seat. No
 *   fallback to other officers when those seats are empty;
 * - canApproveRecord(record): canApprove, and the caller neither submitted
 *   nor last edited the record.
 * A seat counts only as officers/{role}, active, held by this account, and
 * before its termEndsAt. Old auto-id officer docs grant nothing.
 */
export function useTreasuryRole(houseId: string): {
  role: TreasuryRole;
  canCreate: boolean;
  canApprove: boolean;
  canApproveRecord: (record: Partial<Authors>) => boolean;
  canViewDrafts: boolean;
  isLoading: boolean;
} {
  const { data: officers, isLoading: officersLoading } = useOfficers(houseId, !!houseId);
  const money = useHouseMoneyAccess(houseId);
  const uid = auth.currentUser?.uid ?? '';
  const isLoading = officersLoading || money === 'checking';

  const access = useMemo(() => {
    if (isLoading || !officers || !uid) {
      return { role: 'member' as TreasuryRole, canCreate: false, canApprove: false };
    }
    const isHouseAdmin = money === 'yes';
    const mine = seatsOnly(officers)
      .filter((o) => o.isActive && o.userId === uid && !termEnded(o))
      .map((o) => o.role);
    const isComptroller = mine.includes('comptroller');
    const isTreasurer = mine.includes('treasurer');
    const isPresident = mine.includes('president');

    let role: TreasuryRole = 'member';
    if (isComptroller) role = 'comptroller';
    else if (isTreasurer) role = 'treasurer';
    else if (isPresident) role = 'president';
    else if (isHouseAdmin) role = 'admin';

    const canApprove = isHouseAdmin || isTreasurer || isPresident;
    const canCreate = canApprove || isComptroller;
    return { role, canCreate, canApprove };
  }, [officers, uid, isLoading, money]);

  const canApproveRecord = useCallback(
    (record: Partial<Authors>) =>
      access.canApprove && record.submittedBy !== uid && record.lastEditedBy !== uid,
    [access.canApprove, uid],
  );

  return { ...access, canApproveRecord, canViewDrafts: access.canCreate, isLoading };
}
