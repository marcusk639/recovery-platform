import { useQuery } from '@tanstack/react-query';
import { toArray } from 'lodash';
import { Complaint } from '../../entities/Complaint';
import { House } from '../../entities/House';
import { listHouseComplaints, listMyComplaints } from '../../services/complaints';

export const complaintKeys = {
  all: ['complaints'] as const,
  list: (houseId: string, scope: string) => ['complaints', houseId, scope] as const,
};

/** A complaint as a screen shows it; `legacy` marks one from the old house map. */
export type ComplaintView = Complaint & { guestId?: string; legacy?: boolean };

/**
 * Owner decision OD-7: house staff see every complaint filed in the house;
 * anyone else sees only their own (plaintiff == their auth uid), as the rules
 * allow. Staff also still see complaints left in the old houses/{id}.complaints
 * map during the transition; residents never do.
 */
export function useComplaints(
  house: Pick<House, 'id' | 'complaints'> | null | undefined,
  isStaff: boolean,
  uid: string | undefined,
): { complaints: ComplaintView[]; isLoading: boolean } {
  const houseId = house?.id ?? '';
  const { data, isLoading } = useQuery({
    queryKey: complaintKeys.list(houseId, isStaff ? 'house' : uid ?? ''),
    queryFn: () =>
      isStaff ? listHouseComplaints(houseId) : listMyComplaints(houseId, uid as string),
    enabled: !!houseId && (isStaff || !!uid),
    staleTime: 30_000,
  });
  const filed = (data ?? []) as ComplaintView[];
  const filedIds = new Set(filed.map((c) => c.id));
  const legacy: ComplaintView[] =
    isStaff && house?.complaints
      ? (toArray(house.complaints) as Complaint[])
          .filter((c) => !filedIds.has(c.id))
          .map((c) => ({ ...c, legacy: true }))
      : [];
  return { complaints: [...filed, ...legacy], isLoading };
}
