/**
 * Flags for migrateHouseSubscriptionStatus. Writes need --apply: a bare run is
 * a dry run, like the repo's other migrations (it used to write live unless
 * given --dry-run).
 */
export interface HouseSubStatusArgs {
  dryRun: boolean;
  skipExisting: boolean;
  verifyStripe: boolean;
  limit: number;
}

export function parseHouseSubStatusArgs(args: readonly string[]): HouseSubStatusArgs {
  const apply = args.includes('--apply');
  if (apply && args.includes('--dry-run')) {
    throw new Error('Error: pass either --apply or --dry-run, not both (--apply and --dry-run)');
  }
  const limitIdx = args.indexOf('--limit');
  const limit = limitIdx === -1 ? Infinity : Number(args[limitIdx + 1]);
  if (limitIdx !== -1 && !(Number.isInteger(limit) && limit > 0)) {
    throw new Error('Error: --limit must be a positive integer');
  }
  return {
    dryRun: !apply,
    skipExisting: args.includes('--skip-existing'),
    verifyStripe: args.includes('--verify-stripe'),
    limit,
  };
}
