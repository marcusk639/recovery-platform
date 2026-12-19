import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as oxfordService from '../../services/oxford';
import { OfficerRole } from '../../entities/oxford/Officer';
import { oxfordKeys } from './oxfordQueries';

/**
 * Renew an officer seat's term (D27): new termStartDate, termEndDate and
 * termEndsAt. Owners and managers only (rules: callerRank >= 2).
 */
export const useRenewOfficerTerm = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      houseId: string;
      role: OfficerRole;
      termStartDate: string;
      termEndDate: string;
    }) => oxfordService.renewOfficerTerm(v.houseId, v.role, v.termStartDate, v.termEndDate),
    onSuccess: (_data, v) => {
      queryClient.invalidateQueries({ queryKey: oxfordKeys.officersByHouse(v.houseId) });
    },
  });
};
