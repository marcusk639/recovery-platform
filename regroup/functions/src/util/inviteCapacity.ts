/**
 * Resident capacity for invitations (callable/invitations). Guest and
 * senior-peer invitations consume a slot on the subscription of the house's
 * PRIMARY OWNER (the primary house-roles record, util/houseRoles; never
 * houses.ownerId, which a superAdmin could rewrite before the rules deploy).
 * Admin invitations grant staff access, not a resident slot.
 */
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { HttpsError } from 'firebase-functions/v2/https';
import { InvitationRole } from '../entities/Invitation';
import { primaryOwnerUid } from './houseRoles';
import {
  assertResidentCapacityAvailable,
  recordResidentAccepted,
  roleConsumesResidentSlot,
} from './residentCapacity';

/** A write made in the capacity check's transaction (createInvitation's invitation). */
export type SlotWrite = (tx: FirebaseFirestore.Transaction) => void;

/**
 * Throws if the role takes a slot and none is free; returns the subscription
 * holder. At redeem, pass the invitation's token: it holds the slot checked.
 * `write` runs in the same transaction as the capacity reads, and only when
 * the check passes (for any role), so two concurrent invitations cannot both
 * take the last slot.
 */
export async function assertSlotForRole(
  houseId: string,
  role: InvitationRole,
  redeemingToken?: string,
  write?: SlotWrite,
): Promise<string | undefined> {
  if (!roleConsumesResidentSlot(role)) {
    if (write) await admin.firestore().runTransaction(async (tx) => write(tx));
    return undefined;
  }
  const owner = await primaryOwnerUid(houseId);
  if (!owner) {
    // Fail closed: with no primary owner record there is no subscription to
    // charge the slot to (the backfill lists such houses for the owner).
    logger.warn('invitations: house has no owner record', { houseId });
    throw new HttpsError('failed-precondition', 'house has no owner record');
  }
  await admin.firestore().runTransaction(async (tx) => {
    await assertResidentCapacityAvailable(owner, houseId, redeemingToken, tx);
    write?.(tx);
  });
  return owner;
}

/**
 * Records the accepted resident against the subscription. Best-effort: the
 * grant already succeeded, so a failure must not report the redeem as
 * failed. Occupancy is a cap-enforcement input, not the privilege boundary.
 */
export async function recordSlotTaken(
  owner: string | undefined,
  houseId: string,
  role: InvitationRole,
): Promise<void> {
  if (!roleConsumesResidentSlot(role)) return;
  try {
    await recordResidentAccepted(owner, houseId);
  } catch (error) {
    // The cap is undercounted until this is reconciled, so log what to fix.
    logger.error('redeemInvitation: failed to record resident occupancy', {
      houseId,
      ownerId: owner,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
