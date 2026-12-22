import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { HttpsError } from 'firebase-functions/v2/https';
import { getUser, houseCollection } from '../api/firestore';
import { changeSubscriptionHouses } from './operatorSubscriptionWrite';
import { fetchClaimsByUid, isActiveGuestDoc, isPlausibleUid } from './guestMembership';
import { holds } from './houseRoleStore';
import { Invitation, InvitationRole } from '../entities/Invitation';
import OperatorSubscription from '../entities/OperatorSubscription';

/**
 * Roles that consume a resident (guest) slot on the operator's subscription.
 * "admin" invitations grant house-staff access — not a guest claim — so they
 * are exempt from the resident cap. Mirrors the claim mapping in
 * redeemInvitation (callable/invitations.ts): role=guest|senior-peer grant a
 * "guest" claim, role=admin does not.
 */
const RESIDENT_ROLES: ReadonlySet<InvitationRole> = new Set(['guest', 'senior-peer']);

export const roleConsumesResidentSlot = (role: InvitationRole): boolean => RESIDENT_ROLES.has(role);

/** The invitation being redeemed. Its doc id is its token; an old doc may lack the field. */
const isRedeeming = (inv: Invitation & { id?: string }, redeemingToken?: string): boolean =>
  redeemingToken !== undefined && (inv.token === redeemingToken || inv.id === redeemingToken);

const isPendingResidentInvite = (inv: Invitation, redeemingToken?: string): boolean =>
  !inv.redeemedAt &&
  !isRedeeming(inv, redeemingToken) &&
  roleConsumesResidentSlot(inv.role) &&
  new Date(inv.expiresAt).getTime() >= Date.now();

type Tx = FirebaseFirestore.Transaction;
const db = () => admin.firestore();

/**
 * Outstanding (pending, unexpired, resident-consuming) invitations across the
 * given houses, read in the caller's transaction. One single-field
 * `houseId ==` query per house, so no composite index is needed.
 */
async function countPendingResidentInvites(
  tx: Tx,
  houseIds: string[],
  redeemingToken?: string,
): Promise<number> {
  const perHouse = await Promise.all(
    houseIds.map((id) => tx.get(db().collection('invitations').where('houseId', '==', id))),
  );
  return perHouse
    .flatMap((snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }) as Invitation & { id: string }))
    .filter((inv) => isPendingResidentInvite(inv, redeemingToken)).length;
}

/**
 * Residents living in the given houses now, from the authoritative records,
 * read in the caller's transaction: an account counts once per house when its
 * LIVE custom claims hold the guest claim for the house (server-written; a
 * departure, discharge, move or removal revokes it, triggers/firestore/
 * guestWrite), found through an active guest doc of the house or a role
 * record of the house (house-roles, server-only; covers a redeemed resident
 * whose guest doc is not written yet). Admin-entered residents with no
 * account hold no claim and are not counted, as the old counter never
 * counted them either.
 *
 * Replaces subscriptionMetadata.houses[*].numberOfGuests, which was raised
 * at every redeem and never lowered (and a client could lower it): a house
 * that was once full stayed full after its residents left.
 */
async function countActiveResidents(tx: Tx, houseIds: string[]): Promise<number> {
  const candidates = await Promise.all(
    houseIds.map(async (houseId) => {
      const [guests, roles] = await Promise.all([
        tx.get(db().collection('guests').where('houseId', '==', houseId)),
        tx.get(db().collection('house-roles').where('houseId', '==', houseId)),
      ]);
      const uids = new Set<string>();
      for (const doc of guests.docs) {
        const guest = doc.data();
        if (isActiveGuestDoc(guest) && isPlausibleUid(guest.userId)) uids.add(guest.userId);
      }
      const prefix = `${houseId}_`;
      for (const doc of roles.docs) {
        const uid = doc.id.startsWith(prefix) ? doc.id.slice(prefix.length) : '';
        if (isPlausibleUid(uid)) uids.add(uid);
      }
      return { houseId, uids: [...uids] };
    }),
  );
  // Errors propagate: a cap check must not guess (fetchClaimsByUid).
  const claimsByUid = await fetchClaimsByUid(candidates.flatMap((c) => c.uids));
  return candidates.reduce(
    (sum, { houseId, uids }) =>
      sum + uids.filter((uid) => holds(claimsByUid.get(uid) ?? undefined, 'guest', houseId)).length,
    0,
  );
}

/**
 * Enforces the operator's resident cap before a guest/senior-peer invitation
 * is created or accepted. Counts BOTH the residents living in the houses now
 * (countActiveResidents) and outstanding pending invitations, summed across
 * every house on the subscription — counting only accepted residents would
 * let an operator blow past the cap by sending many invitations at once and
 * having them all accepted later.
 *
 * Every read is made in `tx`, the transaction that also writes the
 * invitation at create (util/inviteCapacity), so two concurrent invitations
 * cannot both take the last slot.
 *
 * Deliberately FAILS OPEN (allows the operation) when the limit cannot be
 * resolved — e.g. the house has no owner on record, the owner has no
 * subscriptionMetadata, or `maxResidents` was never persisted (a legacy,
 * pre-tier subscriber). This is a revenue-protection check, not a security
 * boundary, and this product's domain is recovery housing: silently
 * blocking a legitimate resident invite is more operationally harmful than
 * a temporarily-unenforced cap. The anomaly is logged (ids + limit only,
 * never names/emails) so billing/ops can follow up.
 *
 * `maxResidents === null` (Enterprise/Network tiers) is unlimited by design
 * and is intentionally NOT logged — that's an expected, valid state, not an
 * anomaly.
 *
 * `redeemingToken` is the invitation being redeemed, when this runs at redeem:
 * it is still pending then, and the slot checked here is its own, so it is
 * not counted twice (SUB-037: else the resident who fills the cap is refused).
 */
export async function assertResidentCapacityAvailable(
  ownerId: string | undefined,
  houseId: string,
  redeemingToken: string | undefined,
  tx: Tx,
): Promise<void> {
  if (!ownerId) {
    logger.warn('residentCapacity: house has no resolvable owner — allowing', {
      houseId,
    });
    return;
  }

  const ownerSnap = await tx.get(db().collection('users').doc(ownerId));
  const meta = ownerSnap.exists
    ? (ownerSnap.data()?.subscriptionMetadata as OperatorSubscription | undefined)
    : undefined;
  const maxResidents = meta?.maxResidents;

  if (!meta || maxResidents === undefined) {
    logger.warn('residentCapacity: unresolvable maxResidents for owner — allowing', {
      ownerId,
      houseId,
    });
    return;
  }
  if (maxResidents === null) {
    return; // unlimited tier
  }

  const houseIds = Object.keys(meta.houses ?? {});
  if (!houseIds.includes(houseId)) houseIds.push(houseId);

  const [pending, residents] = await Promise.all([
    countPendingResidentInvites(tx, houseIds, redeemingToken),
    countActiveResidents(tx, houseIds),
  ]);
  const current = residents + pending;

  if (current + 1 > maxResidents) {
    logger.info('residentCapacity: blocked at plan limit', {
      ownerId,
      houseId,
      maxResidents,
    });
    throw new HttpsError(
      'failed-precondition',
      `This plan supports up to ${maxResidents} residents. Upgrade to add more.`,
    );
  }
}

/**
 * Raises the newly-accepted resident's house in the `numberOfGuests`
 * occupancy counter. The invite cap no longer reads that counter (it counts
 * the residents living there, countActiveResidents), and no departure lowers
 * it, so it is a running total of redeems, not occupancy. Same tier-only guard
 * as updateSubscriptionGuests' add, but it neither refuses nor checks the cap:
 * the cap was checked when the invitation was created and redeemed.
 * A house missing from the owner's map is counted there all the same, which
 * takes a property slot, and logged at error for ops to reconcile. A house
 * whose doc is gone (deleted since the invitation) isn't brought back:
 * onHouseDeleted freed its slot. The house is read in the count's
 * transaction, so a delete whose slot is freed while the count is written is
 * seen too. No-op for non-tier subscriptions and
 * when the owner can't be resolved.
 */
export async function recordResidentAccepted(
  ownerId: string | undefined,
  houseId: string,
): Promise<void> {
  if (!ownerId) return;
  const owner = await getUser(ownerId);
  const meta = owner?.subscriptionMetadata;
  if (!meta?.tier) return;

  const houseRef = houseCollection.doc(houseId);
  // From the stored map, writing only it: see changeSubscriptionHouses.
  // Set in the transaction's callback, which may run more than once: the last run wins.
  let outcome = 'counted' as 'counted' | 'added' | 'deleted';
  await changeSubscriptionHouses(ownerId, async (houses, _stored, tx) => {
    if (houseId in houses) {
      outcome = 'counted';
    } else if (!(await tx.get(houseRef)).exists) {
      outcome = 'deleted';
      return houses;
    } else {
      outcome = 'added';
    }
    return { ...houses, [houseId]: { numberOfGuests: (houses[houseId]?.numberOfGuests ?? 0) + 1 } };
  });
  if (outcome === 'added') {
    logger.error(
      'residentCapacity: accepted resident for a house not on the plan; it now takes a property slot there',
      { ownerId, houseId },
    );
  } else if (outcome === 'deleted') {
    logger.warn('residentCapacity: accepted resident for a deleted house; not counted', {
      ownerId,
      houseId,
    });
  }
}
