import { Injectable } from '@angular/core';
import { AngularFireAuth } from '@angular/fire/auth';
import firebase from 'firebase/app';
import { AuthService } from './auth-service.service';
import { CloudFunctionService } from '../functions/cloud-function.service';

/** No signed-in, non-anonymous account with an email. */
export const NOT_SIGNED_IN_CODE = 'account/not-signed-in';
/** The account has no password sign-in, so it cannot re-authenticate here. */
export const NO_PASSWORD_CODE = 'account/no-password-sign-in';
/** The deletion may have run, but it can't be confirmed; the user is signed out. */
export const DELETION_UNCONFIRMED_CODE = 'account/deletion-unconfirmed';

/**
 * Re-auth failures that can mean the account is already gone: the server
 * deleted it but the callable's response was lost. `auth/invalid-credential`
 * is included because email-enumeration protection can report a deleted user
 * that way. Each is only a hint; `checkAccount` decides.
 */
const MAYBE_GONE_REAUTH_CODES = [
  'auth/user-not-found',
  'auth/user-disabled',
  'auth/user-token-expired',
  'auth/invalid-credential',
];
/** Reload failures that leave it unknown whether the account still exists. */
const UNCONFIRMED_RELOAD_CODES = ['auth/user-token-expired', 'auth/user-disabled'];

type AccountState = 'exists' | 'gone' | 'unconfirmed';

const errorCode = (err: unknown): string | undefined => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
};

const codedError = (code: string, message: string): Error =>
  Object.assign(new Error(message), { code });

/**
 * Deletes the signed-in user's own account through the `deleteAccount`
 * callable (regroup/functions callable/account.ts), as mobile
 * services/account.ts does. The callable requires a sign-in at most 300 s old,
 * so the password is re-checked immediately before every call, and the token
 * refreshed so it carries the new `auth_time`.
 *
 * After a failure, Firebase is asked whether the account still exists:
 * confirmed gone (an earlier attempt succeeded server-side) resolves as a
 * deletion; unknown signs out and rejects with DELETION_UNCONFIRMED_CODE;
 * otherwise the original error is rethrown unchanged (wrong password, or the
 * callable's HttpsError with its code, message and `details.partial`).
 *
 * Never logs the password, the email or an error message; codes only.
 */
@Injectable({
  providedIn: 'root',
})
export class AccountDeletionService {
  constructor(
    private auth: AngularFireAuth,
    private functions: CloudFunctionService,
    private authService: AuthService,
  ) {}

  async deleteMyAccount(password: string): Promise<void> {
    const user = await this.auth.currentUser;
    if (!user || user.isAnonymous || !user.email) {
      throw codedError(NOT_SIGNED_IN_CODE, 'No signed-in account');
    }
    const hasPassword = (user.providerData || []).some((p) => p?.providerId === 'password');
    if (!hasPassword) {
      throw codedError(NO_PASSWORD_CODE, 'This account has no password sign-in');
    }
    try {
      await user.reauthenticateWithCredential(this.credentialFor(user.email, password));
    } catch (err) {
      if (!MAYBE_GONE_REAUTH_CODES.includes(errorCode(err))) throw err;
      await this.settleFailure(user, err);
      return;
    }
    try {
      await user.getIdToken(true);
      await this.functions.deleteAccount();
    } catch (err) {
      await this.settleFailure(user, err);
      return;
    }
    await this.signOutQuietly();
  }

  /**
   * Await `currentUser` before calling this: AngularFire 6.1 lazy-loads
   * firebase/auth, so `firebase.auth` is only defined once it has resolved.
   */
  protected credentialFor(email: string, password: string): firebase.auth.AuthCredential {
    return firebase.auth.EmailAuthProvider.credential(email, password);
  }

  /** Only `auth/user-not-found` proves the account is gone. */
  private async checkAccount(user: firebase.User): Promise<AccountState> {
    try {
      await user.reload();
      return 'exists';
    } catch (err) {
      const code = errorCode(err);
      if (code === 'auth/user-not-found') return 'gone';
      if (UNCONFIRMED_RELOAD_CODES.includes(code)) return 'unconfirmed';
      return 'exists';
    }
  }

  private async settleFailure(user: firebase.User, err: unknown): Promise<void> {
    const state = await this.checkAccount(user);
    if (state === 'exists') throw err;
    await this.signOutQuietly();
    if (state === 'unconfirmed') {
      throw codedError(
        DELETION_UNCONFIRMED_CODE,
        "We couldn't confirm your account was deleted. Sign in again to check.",
      );
    }
  }

  /** A failed sign-out after deletion must not mask the outcome. */
  private async signOutQuietly(): Promise<void> {
    this.authService.user = null;
    try {
      await this.auth.signOut();
    } catch (err) {
      console.error('Sign-out failed after account deletion', errorCode(err));
    }
  }
}
