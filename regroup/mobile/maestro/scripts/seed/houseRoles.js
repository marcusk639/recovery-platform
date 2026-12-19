/**
 * A house-roles record as the server writes it (functions/src/util/houseRoleStore.ts
 * HouseRoleRecord). houseId is required: primaryOwnerUid and staffUids find records
 * by querying it, so without it a seeded house has no owner record and its guest
 * and peer-leader invitations are refused.
 */
function roleRecord(houseId, { tier, primary = false, grantedBy, grantedAt }) {
  if (!houseId) throw new Error('roleRecord: houseId is required');
  return { houseId, tier, primary, grantedBy, grantedAt, via: 'seed' };
}

module.exports = { roleRecord };
