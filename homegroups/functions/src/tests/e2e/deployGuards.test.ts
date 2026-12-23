/**
 * The deploy-side guards around the e2e tooling:
 * - firebase.json's functions.ignore keeps .secret.local (Stripe test keys,
 *   webhook secret) and the emulator-only scripts out of the upload archive;
 * - firebase.e2e.json refuses any deploy, on every resource it names.
 * firebase-tools matches ignore globs against absolute paths with minimatch
 * { matchBase: true, dot: true } (lib/fsAsync.js readdirRecursive), as here.
 * It filters each directory as it walks, so node_modules is checked as the
 * directory path itself.
 */
import { spawnSync } from 'child_process';
import * as path from 'path';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const minimatch = require('minimatch');

const HOMEGROUPS = path.resolve(__dirname, '../../../..');
const FUNCTIONS = path.join(HOMEGROUPS, 'functions');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const prodConfig = require(path.join(HOMEGROUPS, 'firebase.json'));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const e2eConfig = require(path.join(HOMEGROUPS, 'firebase.e2e.json'));

const ignoredBy = (globs: string[], relPath: string) =>
  globs.some((glob) =>
    minimatch(path.join(FUNCTIONS, relPath), glob, { matchBase: true, dot: true }),
  );

describe.each([
  ['firebase.json', prodConfig.functions.ignore],
  ['firebase.e2e.json', e2eConfig.functions[0].ignore],
])('%s functions.ignore', (_name, globs: string[]) => {
  it('lists *.local and **/scripts/e2e/**', () => {
    expect(globs).toEqual(
      expect.arrayContaining(['*.local', '**/scripts/e2e/**', 'node_modules', '.git']),
    );
  });

  it.each([
    '.secret.local',
    '.env.local',
    'scripts/e2e/seed.js',
    'scripts/e2e/emulator-admin-shim.js',
    'node_modules',
  ])('keeps %s out of the archive', (relPath) => {
    expect(ignoredBy(globs, relPath)).toBe(true);
  });

  it.each(['lib/index.js', 'package.json', 'package-lock.json', 'scripts/checkStripeAccount.ts'])(
    'still packages %s',
    (relPath) => {
      expect(ignoredBy(globs, relPath)).toBe(false);
    },
  );
});

describe('firebase.e2e.json deploy guard', () => {
  const guard = 'node "$PROJECT_DIR/scripts/refuse-emulator-deploy.js" firebase.e2e.json';

  it('puts the guard in the predeploy of every resource it names', () => {
    const resources = Object.keys(e2eConfig).filter((key) => key !== 'emulators');
    expect(resources.sort()).toEqual(['firestore', 'functions', 'storage']);
    for (const block of [...e2eConfig.functions, e2eConfig.firestore, e2eConfig.storage]) {
      expect(block.predeploy).toEqual([guard]);
    }
  });

  it('refuse-emulator-deploy.js exits non-zero and says why', () => {
    const res = spawnSync(
      process.execPath,
      [path.join(HOMEGROUPS, 'scripts/refuse-emulator-deploy.js'), 'firebase.e2e.json'],
      {
        encoding: 'utf8',
      },
    );
    expect(res.status).not.toBe(0);
    expect(res.stderr).toMatch(/emulators only\. Deploy blocked/);
  });
});
