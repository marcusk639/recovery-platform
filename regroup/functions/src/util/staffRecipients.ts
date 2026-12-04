/**
 * Who to notify about a house: the staff uids from the server-only role records
 * (`house-roles/{houseId}_{uid}`, util/houseRoleStore.ts) plus the house's
 * `superAdminId` (createHouses writes the owner's uid there).
 *
 * Never `houses.adminIds` / `superAdminIds`: those hold admins-record ids from
 * createAdminId(), not uids, so a notification addressed to one reached nobody
 * and only the owner was ever told. Every staff notification resolves its
 * recipients here.
 *
 * `peerLeaders` is required, so each caller decides:
 *   - money (rent, payment failures, Stripe disputes and Connect): false, the
 *     tiers isHouseMoneyStaff admits (peer leaders are refused house money,
 *     owner decision 2026-11-10);
 *   - resident applications: false (owner decision 2026-11-27);
 *   - activity disputes: true (peer leaders decide them).
 */
import { staffUids } from './houseRoleStore';

export async function houseStaffRecipients(
  houseId: string,
  house: { superAdminId?: unknown } | undefined,
  { peerLeaders }: { peerLeaders: boolean },
): Promise<string[]> {
  const owner = typeof house?.superAdminId === 'string' ? house.superAdminId : '';
  const uids = [...(await staffUids(houseId, { peerLeaders })), owner];
  return [...new Set(uids.filter((uid) => uid !== ''))];
}

/**
 * The house's owners: the owner role records (primary and co-owners) plus
 * `superAdminId`. For what managers do and owners are told of (a refund).
 */
export async function houseOwnerRecipients(
  houseId: string,
  house: { superAdminId?: unknown } | undefined,
): Promise<string[]> {
  const owner = typeof house?.superAdminId === 'string' ? house.superAdminId : '';
  const uids = [...(await staffUids(houseId, { peerLeaders: false, managers: false })), owner];
  return [...new Set(uids.filter((uid) => uid !== ''))];
}
