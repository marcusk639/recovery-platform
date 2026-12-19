#!/usr/bin/env node
/**
 * Reset the local Firebase emulators and seed the fixtures the Maestro flows
 * expect. Emulator-only: guard.js refuses any project that is not demo- and any
 * non-loopback emulator host.
 *
 *   E2E_TEST_PASSWORD=... node maestro/scripts/seed/index.js
 *
 * Optional env:
 *   GCLOUD_PROJECT          default demo-regroup-e2e (what the E2EEmulator app uses)
 *   E2E_STRIPE_ACCOUNT_ID   a test-mode connected account in the e2e Stripe sandbox.
 *                           Needed by flows that load Stripe data (the payment
 *                           dashboard, the PaymentSheet); without it the house
 *                           gets a placeholder and those screens fail to load.
 *   E2E_RENT_CENTS          resident A's balance, default 15000. The PaymentSheet's
 *                           idempotency key includes the amount, so vary it to
 *                           repeat a pay case against the same sandbox.
 *
 * Needs the auth, firestore and functions emulators: the seed waits for
 * Firestore triggers (house subscription status, the dispute mirror) to settle.
 * Logs ids and counts only.
 */
const { seedTarget } = require('./guard');

const target = seedTarget(process.env);
process.env.GCLOUD_PROJECT = target.projectId;
process.env.FIRESTORE_EMULATOR_HOST = target.firestoreHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = target.authHost;

const { initializeApp } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const d = require('./docs');
const { LAPSED_HOUSE, lapsedHouse } = require('./lapsedHouse');
const { DEMO_HOUSE, demoHouse } = require('./demoHouse');
const { rolelessAccount } = require('./rolelessAccount');
const { roleRecord } = require('./houseRoles');
const { waitUntil, waitForQuiet, docTimes } = require('./settle');

const PLACEHOLDER_STRIPE_ACCOUNT = 'acct_e2e_placeholder';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The reset's delete triggers write in one burst (gaps under 50 ms locally). The
// seed's own triggers run in hops a few hundred ms apart (largest gap seen
// locally 390 ms), so a second with no writes means they have finished.
const RESET_QUIET_MS = 300;
const SEED_QUIET_MS = 1000;

async function resetEmulators({ projectId, firestoreHost, authHost }) {
  const urls = [
    `http://${firestoreHost}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
    `http://${authHost}/emulator/v1/projects/${projectId}/accounts`,
  ];
  for (const url of urls) {
    // The Firestore emulator now and then answers a reset with 499 while the
    // functions emulator's triggers are still writing; a retry clears it.
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(url, { method: 'DELETE' });
      if (res.ok) break;
      if (attempt >= 3) {
        throw new Error(`Emulator reset failed (${res.status}) for ${url}`);
      }
      await sleep(1000 * attempt);
    }
  }
}

async function main() {
  initializeApp({ projectId: target.projectId });
  const auth = getAuth();
  const db = getFirestore();
  const now = Date.now();
  const stripeAccountId = process.env.E2E_STRIPE_ACCOUNT_ID || PLACEHOLDER_STRIPE_ACCOUNT;

  // The reset fires onHouseDeleted for every house, which tombstones it and then
  // frees its slot in the owner's houses map. Let those finish before the owners'
  // users docs are rewritten, or a late one removes a fresh seeded slot.
  const housesBefore = (await db.collection('houses').select().get()).docs.map((doc) => doc.id);
  await resetEmulators(target);
  if (housesBefore.length > 0) {
    await waitUntil(async () => {
      const tombstones = await db.getAll(...housesBefore.map((id) => db.doc(`houseTombstones/${id}`)));
      return tombstones.every((t) => t.exists);
    }, "the reset's house delete triggers");
  }
  await waitForQuiet(() => docTimes(db), { quietMs: RESET_QUIET_MS });

  const manager = d.operator('manager', d.HOUSE, false, now);
  const oxford = d.operator('oxford-operator', d.OXFORD, true, now);
  const guestA = d.resident('guest-a', Number(process.env.E2E_RENT_CENTS || 15000));
  const guestB = d.resident('guest-b', 0);
  // Not onboarded yet, for oxford-onboarding.yaml. The other Oxford house has finished.
  const oxfordNew = d.operator('oxford-new-operator', d.OXFORD_NEW, true, now);
  // Staff below the owner on the test house (OPS-042, the peer-leader flows).
  const staffManager = d.staff('staff-manager', 'manager');
  const peerLeader = d.staff('peer-leader', 'peerLeader');
  // A blocked house and its resident, for resident-limited-view.yaml.
  const lapsed = lapsedHouse(now, Timestamp);
  // Signed up with no role (AA-30), for landing-signed-in-sign-out.yaml.
  const roleless = rolelessAccount();
  const people = [
    manager,
    oxford,
    oxfordNew,
    lapsed.operator,
    guestA,
    guestB,
    lapsed.resident,
    staffManager,
    peerLeader,
    roleless,
  ];

  // 1. Accounts, claims and users docs, before houses: the subscription trigger reads them.
  for (const p of people) {
    await auth.createUser({
      uid: p.uid,
      email: p.email,
      password: target.password,
      emailVerified: true,
    });
    await auth.setCustomUserClaims(p.uid, p.claims);
    await db.doc(`users/${p.uid}`).set(p.user);
  }
  for (const p of [manager, oxford, oxfordNew, lapsed.operator, staffManager, peerLeader]) {
    await db.doc(`admins/${p.uid}`).set(p.admin);
  }
  // The App Review demo account (demo-account-refused.yaml), with the password
  // the app's Demo link uses rather than the shared test password.
  const demo = demoHouse(now);
  await auth.createUser({
    uid: demo.account.uid,
    email: demo.account.email,
    password: demo.account.password,
    emailVerified: true,
  });
  await auth.setCustomUserClaims(demo.account.uid, demo.account.claims);
  await db.doc(`users/${demo.account.uid}`).set(demo.account.user);
  await db.doc(`admins/${demo.account.uid}`).set(demo.account.admin);
  await db.doc('config/demoAccount').set(demo.config);

  // 2. Houses and their owner role records.
  await db.doc(`houses/${d.HOUSE}`).set(
    d.house(d.HOUSE, 'E2E Test House', manager.uid, now, {
      stripeAccountId,
      stripeStatus: 'active',
    }),
  );
  await db.doc(`houses/${d.OXFORD}`).set(
    d.house(d.OXFORD, 'E2E Oxford House', oxford.uid, now, {
      houseType: 'oxford',
      oxfordOnboardingComplete: true,
      oxfordEnabled: true,
      currentCapacity: 0,
    }),
  );
  const ownerRole = { tier: 'owner', primary: true, grantedBy: 'seed', grantedAt: d.iso(now) };
  await db.doc(`house-roles/${d.HOUSE}_${manager.uid}`).set(roleRecord(d.HOUSE, ownerRole));
  for (const p of [staffManager, peerLeader]) {
    const staffRole = { tier: p.tier, grantedBy: manager.uid, grantedAt: d.iso(now) };
    await db.doc(`house-roles/${d.HOUSE}_${p.uid}`).set(roleRecord(d.HOUSE, staffRole));
  }
  await db.doc(`house-roles/${d.OXFORD}_${oxford.uid}`).set(roleRecord(d.OXFORD, ownerRole));
  await db.doc(`houses/${d.OXFORD_NEW}`).set(
    d.house(d.OXFORD_NEW, 'E2E New Oxford House', oxfordNew.uid, now, {
      houseType: 'oxford',
      oxfordOnboardingComplete: false,
      oxfordEnabled: true,
      currentCapacity: 0,
    }),
  );
  await db.doc(`house-roles/${d.OXFORD_NEW}_${oxfordNew.uid}`).set(roleRecord(d.OXFORD_NEW, ownerRole));
  await db.doc(`houses/${DEMO_HOUSE}`).set(demo.house);
  await db.doc(`house-roles/${DEMO_HOUSE}_${demo.account.uid}`).set(roleRecord(DEMO_HOUSE, ownerRole));
  await db.doc(`houses/${LAPSED_HOUSE}`).set(lapsed.house);
  await db.doc(`house-roles/${LAPSED_HOUSE}_${lapsed.operator.uid}`).set(roleRecord(LAPSED_HOUSE, ownerRole));

  // 3. Residents.
  for (const g of [guestA, guestB, lapsed.resident]) {
    await db.doc(`guests/${g.guest.id}`).set(g.guest);
  }

  // 4. This week's activities: guest-b's (guest-a can dispute them) and one already disputed.
  await db.doc('activities/test-activity-b1').set(d.activity('guest-b', 1, Timestamp, now));
  await db.doc('activities/test-activity-b2').set(
    d.activity('guest-b', 2, Timestamp, now, {
      type: 'meeting',
      data: { type: 'meeting', meetingName: 'AA Monday', meetingType: 'AA', duration: 60 },
    }),
  );
  await db.doc('activities/test-activity-123').set(
    d.activity('guest-a', 3, Timestamp, now, {
      status: 'disputed',
      disputeReason: 'Kitchen was not cleaned.',
      disputedBy: guestB.uid,
      disputedAt: Timestamp.fromMillis(now - 3600000),
    }),
  );

  // 5. Payments.
  for (const p of [...d.payments(Timestamp, now), ...lapsed.payments]) {
    await db.doc(`payments/${p.id}`).set(p);
  }
  // Server-written in the app (rentCharges is client read-only); the Admin SDK may.
  for (const c of d.rentCharges(now)) {
    await db.doc(`rentCharges/${c.id}`).set(c);
  }
  for (const doc of [...d.documents(now), ...lapsed.documents]) {
    await db.doc(`documents/${doc.id}`).set(doc);
  }

  await db.doc(`houses/${d.HOUSE}/applications/test-app-1`).set(d.application(now));
  await db
    .doc(`houses/${d.OXFORD}/business-meetings/e2e-meeting-1`)
    .set(d.businessMeeting(oxford.uid, now));

  // An unredeemed guest invitation with a known token, for the token-form deep
  // link flows (deep-link-invitation-token*.yaml). The doc id is the token
  // itself (functions/src/callable/invitations.ts), so nothing is hashed.
  await db.doc('invitations/e2e-invite-token-1').set({
    token: 'e2e-invite-token-1',
    inviterUid: manager.uid,
    houseId: d.HOUSE,
    role: 'guest',
    invitedEmail: 'e2e-invitee@rats-e2e.com',
    expiresAt: d.iso(now + 7 * 24 * 60 * 60 * 1000),
    createdAt: d.iso(now),
  });

  // Two unredeemed manager invitations to resident B's own email, for the
  // signed-in cold-start flow (deep-link-invitation-accept.yaml): one is
  // accepted as that account, the other is left with "Continue to the app".
  // A manager invitation needs no resident slot and is allowed to a resident.
  for (const token of ['e2e-invite-token-accept', 'e2e-invite-token-continue']) {
    await db.doc(`invitations/${token}`).set({
      token,
      inviterUid: manager.uid,
      houseId: d.HOUSE,
      role: 'admin',
      invitedEmail: guestB.email,
      expiresAt: d.iso(now + 7 * 24 * 60 * 60 * 1000),
      createdAt: d.iso(now),
    });
  }

  // 6. After the dispute-mirror trigger runs, pin the entry the operator flow looks for.
  await waitUntil(async () => {
    const live = (await db.doc(`house-disputes/${d.HOUSE}`).get()).data();
    return Boolean(live?.disputes?.['test-activity-123']);
  }, 'the dispute mirror');
  await db.doc(`house-disputes/${d.HOUSE}`).set({
    disputes: {
      'test-activity-123': {
        id: 'test-dispute-123',
        activityId: 'test-activity-123',
        guestId: 'guest-a',
        houseId: d.HOUSE,
        type: 'chore',
        message: 'Kitchen was not cleaned.',
        disputedBy: guestB.uid,
        status: 'pending',
        challenges: [],
        createdAt: d.iso(now),
        updatedAt: d.iso(now),
      },
    },
  });

  // 7. Let the seed's own triggers finish before a test starts: the activity
  // trigger's week summaries are among the last writes, then nothing for a while.
  await waitUntil(async () => {
    const summaries = await Promise.all(
      [guestA, guestB].map((g) => db.collection('week-summaries').where('guestId', '==', g.guest.id).limit(1).get()),
    );
    return summaries.every((q) => !q.empty);
  }, "the residents' week summaries");
  await waitForQuiet(() => docTimes(db), { quietMs: SEED_QUIET_MS });
  // A reset's onGuestWrite delete event that lands after step 1 revokes the
  // fresh guest claims. Re-apply them last.
  for (const p of people) {
    await auth.setCustomUserClaims(p.uid, p.claims);
  }

  const payments = await db.collection('payments').get();
  console.log(
    `Seeded ${target.projectId}: ${people.length} accounts, 4 houses, 3 activities, ` +
      `${payments.size} payments.` +
      (stripeAccountId === PLACEHOLDER_STRIPE_ACCOUNT
        ? ' E2E_STRIPE_ACCOUNT_ID is not set: the payment dashboard and PaymentSheet flows will fail.'
        : ''),
  );
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  },
);
