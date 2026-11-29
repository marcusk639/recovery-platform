import { User } from '../entities/User';

export type RoleFields = Pick<
  User,
  | 'isAnonymous'
  | 'isGuest'
  | 'isAdmin'
  | 'isSuperAdmin'
  | 'potentialSuperAdmin'
  | 'orgSetupCompleted'
>;

/**
 * AA-30: a signed-in, non-anonymous account whose user doc carries no role
 * flag. The one source of truth for getUserState's NO_USER
 * (improved-navigation-service.ts), which routes such an account to the
 * landing screen still signed in, and for the landing screen's
 * SignedInAccountNotice.
 *
 * A role is isGuest, isAdmin or isSuperAdmin, or potentialSuperAdmin (set at
 * signup) while operator setup is unfinished: isSuperAdmin is written only
 * once setup completes, so potentialSuperAdmin with orgSetupCompleted and no
 * isSuperAdmin is no role.
 */
export function isRolelessSignedIn(user: Partial<RoleFields> | null | undefined): boolean {
  if (!user || user.isAnonymous) return false;
  const hasRole =
    !!user.isGuest ||
    !!user.isAdmin ||
    !!user.isSuperAdmin ||
    (user.potentialSuperAdmin === true && !user.orgSetupCompleted);
  return !hasRole;
}
