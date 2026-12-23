/**
 * The e2e seed may write only to loopback emulators under a demo- project.
 * scripts/e2e/guard.js is plain JS (it runs outside the functions build), so
 * it is required, not imported.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { seedTarget, DEFAULT_PROJECT_ID } = require('../../../scripts/e2e/guard');

const SAFE_ENV = {
  GCLOUD_PROJECT: 'demo-homegroups-e2e',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
};

describe('seedTarget', () => {
  it('accepts loopback emulators under a demo- project', () => {
    expect(seedTarget(SAFE_ENV)).toEqual({
      projectId: 'demo-homegroups-e2e',
      firestoreHost: '127.0.0.1:8080',
      authHost: '127.0.0.1:9099',
    });
  });

  it('defaults the project to demo-homegroups-e2e', () => {
    const { GCLOUD_PROJECT, ...env } = SAFE_ENV;
    expect(GCLOUD_PROJECT).toBeDefined();
    expect(seedTarget(env).projectId).toBe(DEFAULT_PROJECT_ID);
    expect(DEFAULT_PROJECT_ID).toBe('demo-homegroups-e2e');
  });

  it.each(['recovery-connect-cad4b', 'homegroups-e2e', 'my-demo-project'])(
    'refuses the non-demo project %s',
    (projectId) => {
      expect(() => seedTarget({ ...SAFE_ENV, GCLOUD_PROJECT: projectId })).toThrow(
        /only demo- \(emulator-only\) projects/,
      );
    },
  );

  it.each(['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST'])(
    'refuses to run when %s is not set',
    (name) => {
      const env: Record<string, string> = { ...SAFE_ENV };
      delete env[name];
      expect(() => seedTarget(env)).toThrow(new RegExp(`${name} is not set`));
    },
  );

  it.each([
    ['FIRESTORE_EMULATOR_HOST', '10.0.0.5:8080'],
    ['FIRESTORE_EMULATOR_HOST', 'firestore.googleapis.com:443'],
    ['FIREBASE_AUTH_EMULATOR_HOST', 'evil.example:9099'],
    ['FIREBASE_AUTH_EMULATOR_HOST', '127.0.0.1'],
  ])('refuses %s=%s (not a loopback host:port)', (name, host) => {
    expect(() => seedTarget({ ...SAFE_ENV, [name]: host })).toThrow(/must be a loopback host:port/);
  });

  it('accepts localhost and [::1]', () => {
    expect(
      seedTarget({
        ...SAFE_ENV,
        FIRESTORE_EMULATOR_HOST: 'localhost:8080',
        FIREBASE_AUTH_EMULATOR_HOST: '[::1]:9099',
      }).authHost,
    ).toBe('[::1]:9099');
  });
});
