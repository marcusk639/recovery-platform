/**
 * onGuestWrite's occupancy step (M7, 2026-12-15): recounts each house's
 * currentCapacity (its residents with status 'active', houses/occupancy.ts).
 * A recount that changes nothing re-syncs the public listing, which counts on
 * its own, since no house write will fire onHouseListingSync.
 *
 * Every house is tried; each failure goes to `onError` with its house id, so
 * the trigger decides whether to retry (a live event) or log (a late one).
 */
import { ratsFirestore } from '../../api/firestore';
import { recountOccupancy } from '../../houses/occupancy';
import { syncHouseListing } from './houseListing';

export async function recountGuestWriteHouses(
  houseIds: string[],
  onError: (err: unknown, houseId: string) => void,
): Promise<void> {
  for (const houseId of houseIds) {
    try {
      const result = await recountOccupancy(ratsFirestore, houseId, true);
      if (result.kind === 'unchanged') await syncHouseListing(houseId);
    } catch (err) {
      onError(err, houseId);
    }
  }
}
