#!/usr/bin/env node
/**
 * Reset and seed the Homegroups emulators (demo-homegroups-e2e) with the e2e
 * fixtures: clears Auth and Firestore, then writes the accounts in
 * homegroups/e2e/testAccounts.json, their group, membership, meeting and
 * custom claims. Idempotent: every run ends in the same state.
 *
 * Emulator-only: guard.js refuses unless both emulator hosts are set to
 * loopback and the project is a demo- one.
 *
 *   cd homegroups/functions && npm run e2e:seed   # emulators must be running
 */
'use strict';

const path = require('path');
const { seedTarget } = require('./guard');
const { buildSeed } = require('./seed-data');

const FIXTURE = path.resolve(__dirname, '../../../e2e/testAccounts.json');

async function clearEmulator(url) {
  const res = await fetch(url, { method: 'DELETE' });
  if (!res.ok) throw new Error(`Emulator reset failed: DELETE ${url} -> ${res.status}`);
}

async function resetEmulators({ projectId, firestoreHost, authHost }) {
  await clearEmulator(
    `http://${firestoreHost}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
  );
  await clearEmulator(`http://${authHost}/emulator/v1/projects/${projectId}/accounts`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sameClaims = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

/**
 * Set the claims, then re-check after the functions emulator's onMemberWrite
 * runs (it writes the same claims, but a trigger from the reset could land
 * late), re-applying any that drifted.
 */
async function applyClaims(auth, claims) {
  for (let attempt = 0; attempt < 5; attempt++) {
    for (const [uid, value] of Object.entries(claims)) {
      const user = await auth.getUser(uid);
      if (!sameClaims(user.customClaims, value)) await auth.setCustomUserClaims(uid, value);
    }
    await sleep(1500);
    const users = await Promise.all(Object.keys(claims).map((uid) => auth.getUser(uid)));
    if (users.every((u) => sameClaims(u.customClaims, claims[u.uid]))) return;
  }
  throw new Error('Custom claims did not settle after 5 attempts.');
}

async function main() {
  const target = seedTarget(process.env); // throws before anything is touched
  const admin = require('firebase-admin');
  const app = admin.initializeApp({ projectId: target.projectId }, 'homegroups-e2e-seed');
  const auth = app.auth();
  const db = app.firestore();

  const fixture = require(FIXTURE);
  const seed = buildSeed(fixture);

  console.log(`▶ Resetting Auth and Firestore in ${target.projectId} ...`);
  await resetEmulators(target);

  for (const user of seed.users) await auth.createUser(user);
  const batch = db.batch();
  for (const { path: docPath, data } of seed.docs) batch.set(db.doc(docPath), data);
  await batch.commit();
  await applyClaims(auth, seed.claims);

  console.log(
    `✓ Seeded ${seed.users.length} accounts (${seed.users.map((u) => u.uid).join(', ')}), ` +
      `${seed.docs.length} docs, claims for ${Object.keys(seed.claims).length} users.`,
  );
  console.log(`  Accounts and password: homegroups/e2e/testAccounts.json`);
  await app.delete();
}

main().catch((error) => {
  console.error(`✗ Seed failed: ${error.message}`);
  process.exit(1);
});
