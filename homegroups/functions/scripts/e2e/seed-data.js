/**
 * The e2e fixtures, built from homegroups/e2e/testAccounts.json: auth users,
 * Firestore docs (shapes from mobile/src/types/schema.ts) and the custom claims
 * onMemberWrite would derive from the member docs. Pure: seed.js writes them.
 *
 * The group sits in Cupertino, CA, the iOS simulator's default location
 * (the Android emulator's default, Mountain View, is ~15 km away).
 */
'use strict';

const { geohashForLocation } = require('geofire-common');

const PLACE = {
  address: '10300 Torre Ave, Cupertino, CA 95014',
  city: 'Cupertino',
  state: 'CA',
  zip: '95014',
  lat: 37.3229,
  lng: -122.0322,
};

function userDoc(account, now) {
  const inGroup = Boolean(account.groupId);
  return {
    id: account.uid,
    uid: account.uid,
    email: account.email,
    displayName: account.displayName,
    photoUrl: null,
    role: 'user',
    createdAt: now,
    updatedAt: now,
    lastLogin: now,
    homeGroups: inGroup ? [account.groupId] : [],
    ...(account.role === 'admin' ? { adminGroups: [account.groupId] } : {}),
    onboardingComplete: inGroup,
    ...(inGroup
      ? {
          onboardingData: {
            intent: account.role === 'admin' ? 'admin' : 'member',
            groupId: account.groupId,
            ...(account.role === 'admin' ? { action: 'claim' } : {}),
            completedAt: now,
          },
        }
      : {}),
  };
}

function memberDoc(account, now) {
  const isAdmin = account.role === 'admin';
  return {
    id: `${account.groupId}_${account.uid}`,
    groupId: account.groupId,
    userId: account.uid,
    displayName: account.displayName,
    showPhoneNumber: false,
    joinedAt: now,
    isAdmin,
    isTreasurer: false,
    roles: isAdmin ? ['admin', 'member'] : ['member'],
    showSobrietyDate: false,
  };
}

function groupDoc(group, admins, memberCount, now) {
  const yearOut = new Date(now.getTime() + 365 * 864e5);
  return {
    id: group.id,
    name: group.name,
    description: 'Seeded for Homegroups emulator E2E tests.',
    location: `${PLACE.city}, ${PLACE.state}`,
    ...PLACE,
    geohash: geohashForLocation([PLACE.lat, PLACE.lng]),
    placeName: 'Community Hall',
    type: 'AA',
    meetings: [],
    memberCount,
    admins,
    adminUids: admins,
    isClaimed: true,
    pendingAdminRequests: [],
    treasurers: [],
    isPublic: true,
    publicProfileEnabled: true,
    // Active, as a claimed group's subscription is. No Stripe ids: there is no
    // sandbox subscription behind the fixture, so nothing is fetched from Stripe.
    subscriptionStatus: 'active',
    subscriptionExpiresAt: yearOut,
    createdAt: now,
    updatedAt: now,
  };
}

function meetingDoc(group, now) {
  return {
    meetingId: group.meetingId,
    groupId: group.id,
    name: `${group.name} Morning Meeting`,
    type: 'AA',
    day: 'monday',
    time: '07:00',
    isOnline: false,
    location: `${PLACE.city}, ${PLACE.state}`,
    locationName: 'Community Hall',
    ...PLACE,
    geohash: geohashForLocation([PLACE.lat, PLACE.lng]),
    format: 'Open',
    verified: true,
    createdAt: now,
    updatedAt: now,
  };
}

/** Claims exactly as onMemberWrite.rebuildUserClaims builds them. */
function claimsFor(members) {
  return {
    memberGroups: members.map((m) => m.groupId),
    adminGroups: members
      .filter((m) => m.isAdmin || m.roles.includes('admin'))
      .map((m) => m.groupId),
    treasurerGroups: members
      .filter((m) => m.isTreasurer || m.roles.includes('treasurer'))
      .map((m) => m.groupId),
    superAdmin: false,
  };
}

/** { users, docs: [{path, data}], claims: {uid: claims} } for the test accounts. */
function buildSeed(fixture, now = new Date()) {
  const { accounts, group, password } = fixture;
  const grouped = accounts.filter((a) => a.groupId === group.id);
  const members = grouped.map((a) => memberDoc(a, now));
  const admins = grouped.filter((a) => a.role === 'admin').map((a) => a.uid);

  const docs = [
    ...accounts.map((a) => ({ path: `users/${a.uid}`, data: userDoc(a, now) })),
    { path: `groups/${group.id}`, data: groupDoc(group, admins, members.length, now) },
    ...members.map((m) => ({ path: `members/${m.id}`, data: m })),
    { path: `meetings/${group.meetingId}`, data: meetingDoc(group, now) },
  ];
  const claims = Object.fromEntries(
    grouped.map((a) => [a.uid, claimsFor(members.filter((m) => m.userId === a.uid))]),
  );
  const users = accounts.map((a) => ({
    uid: a.uid,
    email: a.email,
    password,
    displayName: a.displayName,
    emailVerified: true,
  }));
  return { users, docs, claims };
}

module.exports = { buildSeed };
