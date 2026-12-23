/**
 * scripts/e2e/seed-data.js builds the e2e fixtures from e2e/testAccounts.json.
 * The custom claims it returns must match what the onMemberWrite trigger
 * derives from the same member docs, or rules would see stale claims.
 */
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { buildSeed } = require('../../../scripts/e2e/seed-data');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const accounts = require('../../../../e2e/testAccounts.json');

const NOW = new Date('2026-12-21T12:00:00Z');
const seed = buildSeed(accounts, NOW);
const docAt = (path: string) => seed.docs.find((d: { path: string }) => d.path === path)?.data;
const uid = (id: string) => accounts.accounts.find((a: { id: string }) => a.id === id).uid;

// The real onMemberWrite.rebuildUserClaims, run against the seed's member
// docs, decides what the claims must be.
let mockMembers: Array<Record<string, unknown>> = [];
const mockSetClaims = jest.fn();
jest.mock('firebase-functions', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
// onMemberWrite is built on utils/v1Functions, which calls runWith({ secrets }).
jest.mock('firebase-functions/v1', () => {
  const v1 = { firestore: { document: () => ({ onWrite: (handler: unknown) => handler }) } };
  return { ...v1, runWith: () => v1 };
});
jest.mock('../../utils/firebase', () => ({
  db: {
    collection: () => ({
      where: (_field: string, _op: string, userId: string) => ({
        get: async () => ({
          docs: mockMembers.filter((m) => m.userId === userId).map((m) => ({ data: () => m })),
        }),
      }),
    }),
  },
  auth: {
    getUser: async () => ({ customClaims: {} }),
    setCustomUserClaims: (...args: unknown[]) => mockSetClaims(...args),
  },
}));
jest.mock('../../triggers/firestore/syncGroupMemberCount', () => ({
  syncGroupMemberCount: jest.fn(),
}));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { rebuildUserClaims } = require('../../triggers/firestore/onMemberWrite');

/** The claims rebuildUserClaims sets for a user, or null when it sets none. */
async function triggerClaims(userId: string) {
  mockMembers = seed.docs
    .filter((d: { path: string }) => d.path.startsWith('members/'))
    .map((d: { data: Record<string, unknown> }) => d.data);
  mockSetClaims.mockClear();
  await rebuildUserClaims(userId);
  return mockSetClaims.mock.calls.length ? mockSetClaims.mock.calls[0][1] : null;
}

describe('buildSeed', () => {
  it('creates one auth user per test account, with its uid and email', () => {
    expect(seed.users.map((u: { uid: string }) => u.uid)).toEqual([
      'e2e-admin',
      'e2e-member',
      'e2e-newuser',
    ]);
    expect(seed.users.every((u: { password: string }) => u.password === accounts.password)).toBe(
      true,
    );
  });

  it('makes the admin a claimed admin of an active group', () => {
    const group = docAt('groups/e2e-group-1');
    expect(group.name).toBe('E2E Sunrise Group');
    expect(group.isClaimed).toBe(true);
    expect(group.admins).toEqual([uid('admin')]);
    expect(group.adminUids).toEqual([uid('admin')]);
    expect(group.subscriptionStatus).toBe('active');
    expect(group.subscriptionExpiresAt.getTime()).toBeGreaterThan(NOW.getTime());
    expect(group.memberCount).toBe(2);
  });

  it('keys member docs {groupId}_{userId}, admin and member only', () => {
    expect(docAt(`members/e2e-group-1_${uid('admin')}`)).toMatchObject({
      isAdmin: true,
      roles: ['admin', 'member'],
    });
    expect(docAt(`members/e2e-group-1_${uid('member')}`)).toMatchObject({
      isAdmin: false,
      roles: ['member'],
    });
    expect(
      seed.docs.some(
        (d: { path: string }) => d.path.includes(uid('newuser')) && d.path.startsWith('members/'),
      ),
    ).toBe(false);
  });

  it('gives the group at least one meeting', () => {
    expect(docAt('meetings/e2e-meeting-1')).toMatchObject({
      groupId: 'e2e-group-1',
      verified: true,
    });
  });

  it.each(['admin', 'member', 'newuser'])(
    'sets the same claims for %s as onMemberWrite would',
    async (id) => {
      const expected = await triggerClaims(uid(id));
      if (id === 'newuser') {
        // No membership: the trigger never runs for this user, so the seed sets none.
        expect(expected).toEqual({
          memberGroups: [],
          adminGroups: [],
          treasurerGroups: [],
          superAdmin: false,
        });
        expect(seed.claims[uid(id)]).toBeUndefined();
      } else {
        expect(seed.claims[uid(id)]).toEqual(expected);
      }
    },
  );

  it('leaves the new user without a group and before onboarding', () => {
    expect(docAt(`users/${uid('newuser')}`)).toMatchObject({
      homeGroups: [],
      onboardingComplete: false,
    });
  });
});
