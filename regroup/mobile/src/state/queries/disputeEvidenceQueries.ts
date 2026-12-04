import { useQuery } from '@tanstack/react-query';
import { listDisputeEvidence, type DisputeEvidence } from '../../services/disputeEvidence';

export const disputeEvidenceKeys = {
  all: ['disputeEvidence'] as const,
  house: (houseId: string) => [...disputeEvidenceKeys.all, 'house', houseId] as const,
};

/**
 * The house's rent disputes still awaiting Regroup's answer, for the Payment
 * Dashboard's "Add evidence" action (owners and managers; the callable checks
 * again). `enabled` only when there is a disputed payment to look up.
 */
export function useDisputeEvidence(houseId: string, enabled: boolean) {
  return useQuery<DisputeEvidence[]>({
    queryKey: disputeEvidenceKeys.house(houseId),
    queryFn: () => listDisputeEvidence(houseId),
    enabled: enabled && !!houseId,
    staleTime: 30000,
  });
}
