// The live migrations (migrate-admin.ts, migrate-full.ts) take an explicit
// --project, refuse a key for another project, and ask production to type its
// id even with --yes.
const {
  PRODUCTION_PROJECT,
  splitArgs,
  checkServiceAccountProject,
  confirmLiveRun,
} = require('./migrationTarget');

describe('splitArgs', () => {
  it('takes --project=<id> and leaves the positionals in order', () => {
    expect(splitArgs(['execute', '--project=regroup-e2e', './key.json', '--yes'])).toEqual({
      projectId: 'regroup-e2e',
      positional: ['execute', './key.json'],
      flags: ['--yes'],
    });
  });

  it.each([
    [['execute']],
    [['execute', '--project=']],
    [['execute', '--project', 'phoenix-cleanhouse']],
    [['execute', '--project=Phoenix_Cleanhouse']],
    [['execute', '--project=../x']],
    [['execute', '--project=regroup-e2e', '--project=phoenix-cleanhouse']],
  ])('refuses %j without exactly one valid --project=<id>', (args) => {
    expect(() => splitArgs(args)).toThrow(/--project=<id>/);
  });
});

describe('checkServiceAccountProject', () => {
  it('accepts a key for the named project', () => {
    expect(() =>
      checkServiceAccountProject({ project_id: 'regroup-e2e' }, 'regroup-e2e'),
    ).not.toThrow();
  });

  it.each([{ project_id: 'phoenix-cleanhouse' }, {}, null])(
    'refuses a key %j that is not for the named project',
    (key) => {
      expect(() => checkServiceAccountProject(key, 'regroup-e2e')).toThrow(/regroup-e2e/);
    },
  );
});

describe('confirmLiveRun', () => {
  const asker = (answer) => jest.fn().mockResolvedValue(answer);

  it('asks production to type its id even with --yes', async () => {
    const ask = asker(PRODUCTION_PROJECT);
    await expect(confirmLiveRun(PRODUCTION_PROJECT, { yes: true, ask })).resolves.toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toContain(PRODUCTION_PROJECT);
  });

  it.each(['yes', 'EXECUTE', 'phoenix', ''])('refuses production on %p', async (answer) => {
    await expect(
      confirmLiveRun(PRODUCTION_PROJECT, { yes: true, ask: asker(answer) }),
    ).resolves.toBe(false);
  });

  it('lets --yes skip the prompt for a non-production project', async () => {
    const ask = asker('');
    await expect(confirmLiveRun('regroup-e2e', { yes: true, ask })).resolves.toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it('asks a non-production project for the given word without --yes', async () => {
    await expect(
      confirmLiveRun('regroup-e2e', { yes: false, ask: asker('EXECUTE'), word: 'EXECUTE' }),
    ).resolves.toBe(true);
    await expect(
      confirmLiveRun('regroup-e2e', { yes: false, ask: asker('no'), word: 'EXECUTE' }),
    ).resolves.toBe(false);
  });
});

describe('scripts/package.json', () => {
  const fs = require('fs');
  const path = require('path');
  const { scripts } = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

  // migrate:* ran a run-migration.ts that never existed.
  it.each(Object.entries(scripts))('%s runs a script that exists', (name, command) => {
    const target = command.match(/ts-node\s+(\S+)/);
    expect(target).not.toBeNull();
    expect(fs.existsSync(path.join(__dirname, target[1]))).toBe(true);
  });
});
