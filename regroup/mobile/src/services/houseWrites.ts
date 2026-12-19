/**
 * House fields only the server writes. firestore.rules refuses any client
 * change to them on houses/{houseId} (its test pins this list to the rule), so
 * a whole-house save holding an older value than the server's would fail
 * outright. stripeAccountId and stripeStatus decide where rent goes.
 */
export const SERVER_OWNED_HOUSE_FIELDS = [
  'subscriptionStatus',
  'guestGraceEndsAt',
  'stripeAccountApi',
  'superAdminId',
  'houseType',
  'ownerId',
  'rentChargesStartDate',
  'rentChargesStartedAtMs',
  'stripeAccountId',
  'stripeStatus',
  'oxfordEnabled',
  'isDemoHouse',
  'currentCapacity',
] as const;

/**
 * House fields a client writes only with their own update, never as part of a
 * whole-house save (those start from a cached copy that may be stale):
 * peerLeadersCanDischarge (owner decision OD-5, services/peerLeaderDischarge.ts).
 */
const SEPARATELY_WRITTEN_HOUSE_FIELDS = ['peerLeadersCanDischarge'] as const;

/**
 * A copy of a house write without the server-owned fields (or the separately
 * written ones). An update that omits a field leaves the stored value in place.
 */
export function withoutServerOwnedHouseFields<T extends object>(house: T): T {
  const copy = { ...house } as Record<string, unknown>;
  for (const field of [...SERVER_OWNED_HOUSE_FIELDS, ...SEPARATELY_WRITTEN_HOUSE_FIELDS]) {
    delete copy[field];
  }
  return copy as T;
}
