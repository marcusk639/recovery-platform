import { auth } from '../../../firebase-setup';
import { User } from '../../entities/User';

/**
 * The account an earlier attempt of this sign-up already created, when the
 * steps after it (invitation redeem, claims refresh, membership records)
 * failed. A retry resumes from those steps: creating the account again would
 * fail with email-already-in-use, and the invitee had to reopen the link.
 *
 * Only the sign-up itself leaves a real (non-anonymous) account in the store
 * while the form is shown: a user signed in before the invitation arrived sees
 * SignedInInvitation instead (SignUp.tsx). So the account counts as this
 * sign-up's when the store's user is not anonymous, Firebase Auth is signed in
 * as the same uid and not anonymously, and its email is the one being signed
 * up. Anything else creates the account as before.
 */
export function accountCreatedBySignUp(
  user: Partial<User> | null | undefined,
  email: string | undefined,
): User | null {
  const current = auth.currentUser;
  if (!user?.uid || user.isAnonymous !== false) return null;
  if (!current || current.isAnonymous || current.uid !== user.uid) return null;
  const sameEmail =
    !!email && !!current.email && current.email.toLowerCase() === email.toLowerCase();
  return sameEmail ? (user as User) : null;
}
