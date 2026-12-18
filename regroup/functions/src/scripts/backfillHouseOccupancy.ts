/**
 * Recount houses/{houseId}.currentCapacity for every house (M7, 2026-12-15):
 * the number of the house's residents with status 'active' (owner decision).
 * onGuestWrite keeps it from the next guest create, delete, status change or
 * move; this fixes the counts the old client +1/-1 writes left behind
 * (houses/occupancy.ts).
 *
 * Dry run is the DEFAULT — writing requires --apply.
 *
 *   npm run backfill:house-occupancy:dry-run
 *   npm run backfill:house-occupancy:apply
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 node lib/scripts/backfillHouseOccupancy.js
 *
 * The target is scriptBootstrap's: PRODUCTION phoenix-cleanhouse unless
 * FIRESTORE_EMULATOR_HOST or REGROUP_SCRIPT_TARGET=regroup-e2e is set.
 * DEPLOY ORDER: the functions (onGuestWrite recount) must deploy before the
 * firestore rules that make currentCapacity server-only, or counts stop
 * updating. Run this after the functions deploy. Each house is recounted in its own
 * transaction, as the trigger does, so a resident admitted meanwhile is not
 * lost; re-running is safe (an unchanged house is not written). The public
 * listing counts on its own; a recount write here re-syncs a house's listing
 * through onHouseListingSync, and backfill:house-listings re-plans the rest.
 * A house whose recount fails is logged by id and skipped; the run carries
 * on, lists the failed ids at the end and exits 1. Re-run it for those.
 * The loop is houses/occupancySweep.ts, shared with the daily
 * houseOccupancySweep. Logs house ids and counts only.
 */
import './scriptBootstrap';
import * as admin from 'firebase-admin';
import { recountEveryHouse } from '../houses/occupancySweep';

export interface Counts {
  houses: number;
  changed: number;
  unchanged: number;
  /** Ids of houses whose recount failed (logged, skipped). */
  failed: string[];
}

export async function run(database: FirebaseFirestore.Firestore, apply: boolean): Promise<Counts> {
  console.log(`Mode: ${apply ? 'LIVE (writes)' : 'DRY RUN (no writes)'} — house occupancy`);
  const sweep = await recountEveryHouse(database, apply, (houseId, err) =>
    console.error(`  ${houseId}: recount failed`, err),
  );
  const { houses, changed: changedCount, unchanged, failed } = sweep;
  const counts: Counts = { houses, changed: changedCount, unchanged, failed };
  const changed = sweep.changes.map((c) => `  ${c.houseId}: ${String(c.previous)} -> ${c.count}`);

  console.log('\n--- Summary ---');
  console.log(`Houses:            ${counts.houses}`);
  console.log(`${apply ? 'Recounted:        ' : 'Would recount:    '} ${counts.changed}`);
  console.log(`Unchanged:         ${counts.unchanged}`);
  if (changed.length) console.log(`\n${changed.join('\n')}`);
  if (counts.failed.length) console.log(`\nFailed: ${counts.failed.join(', ')} (re-run for these)`);
  if (!apply) console.log('\nNothing was written. Re-run with --apply to commit.');
  return counts;
}

/** 1 when any house failed, so a wrapper or CI sees an incomplete run. */
export function exitCode(counts: Counts): number {
  return counts.failed.length > 0 ? 1 : 0;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<Counts> {
  return run(admin.firestore(), argv.includes('--apply'));
}

if (require.main === module) {
  main().then(
    (counts) => process.exit(exitCode(counts)),
    (err) => {
      console.error('backfillHouseOccupancy failed:', err);
      process.exit(1);
    },
  );
}
