/**
 * Owner decision OD-5: whether peer leaders may discharge residents is a
 * per-house setting, `houses/{houseId}.peerLeadersCanDischarge` (absent means
 * off), that only owners and managers change. Off: a peer leader's discharge
 * is refused by the rules and the app does not offer it. Owners and managers
 * always may. The portal follows the same setting, so these are shared.
 */
import { doc, updateDoc } from '@react-native-firebase/firestore';
import { houseCollection } from './house';

type DischargeSettingHouse = { peerLeadersCanDischarge?: unknown } | null | undefined;

/** Whether the house lets its peer leaders discharge residents. Absent means off. */
export function peerLeadersMayDischarge(house: DischargeSettingHouse): boolean {
  return house?.peerLeadersCanDischarge === true;
}

/**
 * Whether to offer discharging a resident: house staff (the admin claim) who
 * are the owner or a manager (rank from myHouseTiers), or a peer leader where
 * the house allows it.
 */
export function mayDischargeResidents(args: {
  isStaff: boolean;
  isOwnerOrManager: boolean;
  house: DischargeSettingHouse;
}): boolean {
  return args.isStaff && (args.isOwnerOrManager || peerLeadersMayDischarge(args.house));
}

/**
 * Writes the setting on its own, never as part of a whole-house save (those
 * strip it: services/houseWrites.ts), so a stale cached house can't undo it.
 */
export async function setPeerLeadersCanDischarge(houseId: string, on: boolean): Promise<void> {
  await updateDoc(doc(houseCollection, houseId), { peerLeadersCanDischarge: on });
}
