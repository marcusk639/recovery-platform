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

// What onMemberWrite.rebuildUserClaims computes from a user's member docs.
function triggerClaims(userId: string) {
  const members = seed.docs
    .filter((d: { path: string }) => d.path.startsWith('members/'))
    .map((d: { data: Record<string, any> }) => d.data)
    .filter((m: Record<string, any>) => m.userId === userId);
  return {
    memberGroups: members.map((m: any) => m.groupId),
    adminGroups: members
      .filter((m: any) => m.isAdmin || m.roles?.includes('admin'))
      .map((m: any) => m.groupId),
    treasurerGroups: members
      .filter((m: any) => m.isTreasurer || m.roles?.includes('treasurer'))
      .map((m: any) => m.groupId),
    superAdmin: false,
  };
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
    (id) => {
      const expected = id === 'newuser' ? null : triggerClaims(uid(id));
      expect(seed.claims[uid(id)] ?? null).toEqual(expected);
    },
  );

  it('leaves the new user without a group and before onboarding', () => {
    expect(docAt(`users/${uid('newuser')}`)).toMatchObject({
      homeGroups: [],
      onboardingComplete: false,
    });
  });
});
