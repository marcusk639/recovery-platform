// src/navigation/__tests__/improved-navigation-service.userState.test.ts
//
// AA-30: getUserState's NO_USER comes from isRolelessSignedIn, the test the
// landing screen's notice uses. Moving it there changed no routing: every
// combination of the flags getUserState reads gets the state the previous
// implementation (copied below) gave it, and NO_USER for a user is exactly
// isRolelessSignedIn.

jest.mock('../service', () => ({
  __esModule: true,
  default: {},
  navigationRef: { current: null },
}));

import improvedNavigationService, { UserState } from '../improved-navigation-service';
import { User } from '../../entities/User';
import { isRolelessSignedIn } from '../../util/rolelessAccount';

const getUserState = (user: Partial<User> | null): UserState =>
  (
    improvedNavigationService as unknown as { getUserState: (u: Partial<User> | null) => UserState }
  ).getUserState(user);

// getUserState before AA-30's shared helper, verbatim.
function previousGetUserState(user: Partial<User> | null): UserState {
  if (!user) return UserState.NO_USER;
  if (user.isAnonymous) return UserState.ANONYMOUS;
  if (user.isGuest) {
    return user.infoEntered ? UserState.GUEST_COMPLETE : UserState.GUEST_INCOMPLETE;
  }
  if (user.isAdmin && !user.isSuperAdmin) {
    return user.infoEntered ? UserState.ADMIN_COMPLETE : UserState.ADMIN_INCOMPLETE;
  }
  if (user.isSuperAdmin) {
    return user.orgSetupCompleted
      ? UserState.SUPER_ADMIN_COMPLETE
      : UserState.SUPER_ADMIN_INCOMPLETE;
  }
  if (user.potentialSuperAdmin === true && !user.orgSetupCompleted) {
    return UserState.SUPER_ADMIN_INCOMPLETE;
  }
  return UserState.NO_USER;
}

const FLAGS = [
  'isAnonymous',
  'isGuest',
  'isAdmin',
  'isSuperAdmin',
  'potentialSuperAdmin',
  'orgSetupCompleted',
  'infoEntered',
] as const;
const VALUES = [undefined, false, true];

// Every combination of undefined / false / true for each flag (3^7 users).
function allUsers(): Partial<User>[] {
  let users: Partial<User>[] = [{}];
  for (const flag of FLAGS) {
    users = users.flatMap((u) =>
      VALUES.map((v) => (v === undefined ? { ...u } : { ...u, [flag]: v })),
    );
  }
  return users;
}

describe('getUserState with the shared role-less test', () => {
  const users = allUsers();

  it('covers every flag combination', () => {
    expect(users).toHaveLength(3 ** FLAGS.length);
  });

  it('routes every combination as before', () => {
    const changed = users.filter((u) => getUserState(u) !== previousGetUserState(u));
    expect(changed).toEqual([]);
    expect(getUserState(null)).toBe(previousGetUserState(null));
  });

  it('gives NO_USER for a user exactly when isRolelessSignedIn', () => {
    const disagree = users.filter(
      (u) => (getUserState(u) === UserState.NO_USER) !== isRolelessSignedIn(u),
    );
    expect(disagree).toEqual([]);
  });

  it.each<[string, Partial<User>, UserState]>([
    ['no role', { isAnonymous: false }, UserState.NO_USER],
    [
      'potentialSuperAdmin, setup completed, no isSuperAdmin',
      { isAnonymous: false, potentialSuperAdmin: true, orgSetupCompleted: true },
      UserState.NO_USER,
    ],
    [
      'potentialSuperAdmin, setup unfinished',
      { isAnonymous: false, potentialSuperAdmin: true, orgSetupCompleted: false },
      UserState.SUPER_ADMIN_INCOMPLETE,
    ],
    ['a resident', { isAnonymous: false, isGuest: true }, UserState.GUEST_INCOMPLETE],
    ['staff', { isAnonymous: false, isAdmin: true, infoEntered: true }, UserState.ADMIN_COMPLETE],
    ['anonymous', { isAnonymous: true }, UserState.ANONYMOUS],
  ])('%s', (_label, user, expected) => {
    expect(getUserState(user)).toBe(expected);
  });
});
