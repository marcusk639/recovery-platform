/**
 * Owner-run: fill a week the scheduled `weeklyTransfers` run missed (it failed or
 * timed out, and nothing retries it). Recomputes every active resident's summary
 * for the week containing `--at`, in each house's zone, exactly as the job does
 * (scheduled/weeklyTransfers.ts), so an idle week gets its all-zero summary.
 * `backfill:week-summaries` can't do this: it works from activities, and an
 * idle week has none. Dry run is the DEFAULT; writing requires --apply. Target
 * per scriptBootstrap (production by default). Ids and counts only.
 *
 *   npm run weekly:summaries -- --at 2026-01-18T08:00:00Z            # dry run
 *   npm run weekly:summaries -- --at 2026-01-18T08:00:00Z --apply
 */
import './scriptBootstrap';
import * as admin from 'firebase-admin';
import { WeeklyRunResult, runWeeklyTransfers } from '../scheduled/weeklyTransfers';

type Firestore = FirebaseFirestore.Firestore;

export interface Args {
  at: Date;
  apply: boolean;
}

export function parseArgs(argv: string[], now: Date = new Date()): Args {
  const i = argv.indexOf('--at');
  const raw = i >= 0 ? argv[i + 1] : undefined;
  const at = raw && !raw.startsWith('--') ? new Date(raw) : new Date(NaN);
  if (Number.isNaN(at.getTime())) {
    throw new Error('--at <ISO time inside the week to fill> is required');
  }
  if (at.getTime() > now.getTime()) throw new Error('--at is in the future');
  return { at, apply: argv.includes('--apply') };
}

export async function recomputeWeek(
  db: Firestore,
  { at, apply }: Args,
): Promise<{ dryRun: true; activeResidents: number } | ({ dryRun: false } & WeeklyRunResult)> {
  if (!apply) {
    const active = await db.collection('guests').where('status', '==', 'active').get();
    return { dryRun: true, activeResidents: active.size };
  }
  return { dryRun: false, ...(await runWeeklyTransfers(at, { db })) };
}

if (require.main === module) {
  Promise.resolve()
    .then(() => {
      const args = parseArgs(process.argv.slice(2));
      return recomputeWeek(admin.firestore(), args);
    })
    .then((out) => {
      console.log(JSON.stringify(out));
      if (out.dryRun) console.log('Nothing was written. Re-run with --apply.');
    })
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
