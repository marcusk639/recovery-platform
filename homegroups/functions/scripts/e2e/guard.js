/**
 * Where the Homegroups e2e seed may write: the local Firebase emulators, under
 * a demo- project, and nowhere else.
 *
 * demo- project ids are emulator-only by Firebase's design: the Admin SDK never
 * reaches a real project for them. Both emulator hosts must be set (the Admin
 * SDK would otherwise talk to production) and loopback, so a typo in an env
 * var cannot point the seed at another machine.
 */
'use strict';

const DEFAULT_PROJECT_ID = 'demo-homegroups-e2e';
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/;

/**
 * Resolve and validate the seed target from the environment.
 * Throws, naming the problem, when any part is unsafe or missing.
 */
function seedTarget(env) {
  const projectId = env.GCLOUD_PROJECT || DEFAULT_PROJECT_ID;
  if (!projectId.startsWith('demo-')) {
    throw new Error(
      `Refusing to seed project "${projectId}": only demo- (emulator-only) projects are allowed.`,
    );
  }
  const hosts = {};
  for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
    const host = env[name];
    if (!host) {
      throw new Error(
        `Refusing to seed: ${name} is not set, so the Admin SDK would reach real Firebase.`,
      );
    }
    if (!LOOPBACK_HOST.test(host)) {
      throw new Error(`Refusing to seed: ${name} must be a loopback host:port, got "${host}".`);
    }
    hosts[name] = host;
  }
  return {
    projectId,
    firestoreHost: hosts.FIRESTORE_EMULATOR_HOST,
    authHost: hosts.FIREBASE_AUTH_EMULATOR_HOST,
  };
}

module.exports = { seedTarget, DEFAULT_PROJECT_ID };
