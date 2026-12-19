import * as fs from 'fs';
import * as path from 'path';
import { assertNoInheritedSecrets, functionSecretNames } from '../harness/guards';

describe('assertNoInheritedSecrets', () => {
  // The functions emulator spawns workers with the shell's environment under .secret.local's values,
  // so a secret the file doesn't set (or every secret, when firebase-tools drops the file) comes from the shell.
  it.each(['STRIPE_SECRET_KEY', 'STRIPE_TEST_WEBHOOK_SECRET', 'SENDGRID_API_KEY'])(
    'refuses %s set in the environment, without printing its value',
    (name) => {
      let message = '';
      try {
        assertNoInheritedSecrets({ [name]: 'SG.shell.value' });
      } catch (err) {
        message = (err as Error).message;
      }
      expect(message).toMatch(new RegExp(`${name} is set in the environment`));
      expect(message).not.toContain('SG.shell.value');
    },
  );

  it('refuses an empty value too: the emulator would use it', () => {
    expect(() => assertNoInheritedSecrets({ STRIPE_SECRET_KEY: '' })).toThrow(/STRIPE_SECRET_KEY/);
  });

  it('accepts an environment with no function secrets', () => {
    expect(() => assertNoInheritedSecrets({ PATH: '/usr/bin', GCLOUD_PROJECT: 'demo-regroup-payments' })).not.toThrow();
  });

  it("lists every secret the functions declare in config.ts", () => {
    expect(functionSecretNames()).toEqual(
      expect.arrayContaining([
        'SENDGRID_API_KEY',
        'STRIPE_SECRET_KEY',
        'STRIPE_WEBHOOK_SECRET',
        'STRIPE_TEST_WEBHOOK_SECRET',
        'STRIPE_CONNECT_TEST_WEBHOOK_SECRET',
      ]),
    );
  });

  it('finds no defineSecret outside config.ts, which would be missed', () => {
    const src = path.resolve(__dirname, '..', '..', '..', '..', 'functions', 'src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.ts$/.test(entry.name) && !/\.test\.ts$/.test(entry.name) && full !== path.join(src, 'config.ts')) {
          if (/defineSecret\(/.test(fs.readFileSync(full, 'utf8'))) offenders.push(path.relative(src, full));
        }
      }
    };
    walk(src);
    expect(offenders).toEqual([]);
  });
});
