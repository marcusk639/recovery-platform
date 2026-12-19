/**
 * Recounts currentCapacity for every house (M7, houses/occupancy.ts): the
 * daily houseOccupancySweep and the one-off backfill share this loop.
 * Each house is its own transaction, written only on a change. A house whose
 * recount fails goes to `onError` by id and the loop carries on, so one bad
 * house never stops the rest.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { recountOccupancy } from './occupancy';

export interface OccupancyChange {
  houseId: string;
  /** The stored value before the recount (anything, as stored). */
  previous: unknown;
  count: number;
}

export interface OccupancySweep {
  houses: number;
  changed: number;
  unchanged: number;
  /** Ids of houses whose recount failed (reported through onError). */
  failed: string[];
  changes: OccupancyChange[];
}

export async function recountEveryHouse(
  db: Firestore,
  write: boolean,
  onError: (houseId: string, err: unknown) => void,
): Promise<OccupancySweep> {
  // Only the ids are needed here; each recount reads its house itself.
  const houses = await db.collection('houses').select().get();
  const sweep: OccupancySweep = { houses: 0, changed: 0, unchanged: 0, failed: [], changes: [] };
  for (const doc of houses.docs) {
    let result;
    try {
      result = await recountOccupancy(db, doc.id, write);
    } catch (err) {
      onError(doc.id, err);
      sweep.failed.push(doc.id);
      continue;
    }
    if (result.kind === 'missing') continue; // deleted while this ran
    sweep.houses++;
    if (result.kind === 'unchanged') {
      sweep.unchanged++;
      continue;
    }
    sweep.changed++;
    sweep.changes.push({ houseId: doc.id, previous: result.previous, count: result.count ?? 0 });
  }
  return sweep;
}
