/**
 * A house's occupancy (M7, 2026-12-15): houses/{houseId}.currentCapacity is
 * the number of the house's guests (residents) with status 'active' (owner
 * decision: inactive, expelled, discharged, archived or status-less residents
 * do not take a bed). Only the server writes it: the firestore rules refuse
 * any client change. onGuestWrite recounts the house whenever a guest write
 * could change the count, the daily houseOccupancySweep recounts every house
 * (houses/occupancySweep.ts), and the backfill does the same once.
 * The public listing (houses/houseListing.ts) counts with activeResidentsQuery
 * itself, inside its own transaction.
 */
import type { CollectionReference, Firestore } from 'firebase-admin/firestore';

type Data = Record<string, unknown>;
const houseIdOf = (d: Data | undefined): string =>
  typeof d?.houseId === 'string' ? d.houseId : '';

/**
 * The houses whose count a guest write may have changed: a create or a delete,
 * a status change, or a move (both houses). Any other update (rent, webhooks,
 * profile, phase, bed) recounts nothing.
 */
export function occupancyRecountHouses(
  before: Data | undefined,
  after: Data | undefined,
): string[] {
  const from = houseIdOf(before);
  const to = houseIdOf(after);
  const changed = !before || !after || before.status !== after.status || from !== to;
  if (!changed) return [];
  return [...new Set([from, to])].filter((id) => id !== '');
}

/** The aggregation that counts a house's active residents. */
export function activeResidentsQuery(guests: CollectionReference, houseId: string) {
  return guests.where('houseId', '==', houseId).where('status', '==', 'active').count();
}

export type OccupancyOutcome = 'changed' | 'unchanged' | 'missing';

export interface OccupancyRecount {
  kind: OccupancyOutcome;
  /** The stored value before the recount (anything, as stored). */
  previous: unknown;
  /** The number of active residents (undefined for a missing house). */
  count?: number;
}

/**
 * Recounts one house in a transaction that reads the house and the count, so
 * an older recount can't land after a newer one. With `write` false (a dry
 * run) it only reports ('changed' then means it would write). Never creates a
 * house that is gone. Idempotent, so the trigger's retries and out-of-order
 * events converge.
 */
export async function recountOccupancy(
  db: Firestore,
  houseId: string,
  write: boolean,
): Promise<OccupancyRecount> {
  const houseRef = db.collection('houses').doc(houseId);
  return db.runTransaction(async (tx) => {
    const house = await tx.get(houseRef);
    if (!house.exists) return { kind: 'missing', previous: undefined };
    const previous = house.data()?.currentCapacity;
    const aggregate = await tx.get(activeResidentsQuery(db.collection('guests'), houseId));
    const count = aggregate.data().count;
    if (previous === count) return { kind: 'unchanged', previous, count };
    if (write) tx.update(houseRef, { currentCapacity: count });
    return { kind: 'changed', previous, count };
  });
}
