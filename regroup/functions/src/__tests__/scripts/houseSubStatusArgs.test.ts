import { parseHouseSubStatusArgs } from '../../scripts/houseSubStatusArgs';

describe('migrateHouseSubscriptionStatus flags', () => {
  it('is a dry run with no flags, so a bare run writes nothing', () => {
    expect(parseHouseSubStatusArgs([]).dryRun).toBe(true);
  });

  it('still accepts --dry-run', () => {
    expect(parseHouseSubStatusArgs(['--dry-run', '--verify-stripe'])).toMatchObject({
      dryRun: true,
      verifyStripe: true,
    });
  });

  it('writes only with --apply', () => {
    expect(parseHouseSubStatusArgs(['--apply']).dryRun).toBe(false);
  });

  it('refuses --apply together with --dry-run', () => {
    expect(() => parseHouseSubStatusArgs(['--apply', '--dry-run'])).toThrow(
      /--apply and --dry-run/,
    );
  });

  it('reads --skip-existing and --limit', () => {
    expect(parseHouseSubStatusArgs(['--skip-existing', '--limit', '5'])).toMatchObject({
      skipExisting: true,
      limit: 5,
    });
    expect(parseHouseSubStatusArgs([]).limit).toBe(Infinity);
  });

  it.each([['0'], ['-2'], ['abc'], [undefined]])('refuses --limit %s', (value) => {
    const argv = value === undefined ? ['--limit'] : ['--limit', value];
    expect(() => parseHouseSubStatusArgs(argv)).toThrow(/--limit must be a positive integer/);
  });
});
