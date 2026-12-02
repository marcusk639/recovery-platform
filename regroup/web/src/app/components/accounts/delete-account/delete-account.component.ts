import { Component, Inject, OnInit, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormControl } from '@angular/forms';
import { Router } from '@angular/router';
import { User } from 'src/app/entities/User';
import { AuthService } from 'src/app/services/auth/auth-service.service';
import {
  AccountDeletionService,
  DELETION_UNCONFIRMED_CODE,
  NOT_SIGNED_IN_CODE,
  NO_PASSWORD_CODE,
} from 'src/app/services/auth/account-deletion.service';
import {
  DELETED_ITEMS,
  GENERIC_MESSAGE,
  KEPT_ITEMS,
  NO_PASSWORD_MESSAGE,
  OPERATOR_HOUSES_WARNING,
  OTHER_EFFECTS,
  TOO_MANY_ATTEMPTS_MESSAGE,
  WRONG_PASSWORD_MESSAGE,
} from './delete-account.copy';

const WRONG_PASSWORD_CODES = [
  'auth/wrong-password',
  'auth/invalid-credential',
  'auth/invalid-login-credentials',
];
/** Callable codes whose message the server writes for the user (callable/account.ts). */
const SERVER_MESSAGE_CODES = ['permission-denied', 'failed-precondition'];

type Failure = { code?: unknown; message?: unknown; details?: { partial?: unknown } } | null;

/** firebase 8 reports callable codes bare; strip a `functions/` prefix in case. */
const codeOf = (err: Failure): string =>
  typeof err?.code === 'string' ? err.code.replace(/^functions\//, '') : '';

/**
 * The server's operator test is `ownsHouses || hasSubscription`
 * (accountDeletion/targets.ts). The web can't list owned houses (house reads
 * need a house claim, so a query by ownerId is denied), so this is
 * hasSubscription as the server reads it: a subscription or customer id on the
 * stored user doc. signedInAccount() fills empty ids for everyone else.
 */
const holdsSubscription = (account: User): boolean => {
  const meta = account?.subscriptionMetadata;
  return !!(meta?.subscriptionId || meta?.customerId);
};

/**
 * /delete-account: deletes the signed-in account (owner request 2026-11-29).
 * Needs only a signed-in, non-anonymous Firebase Auth account, not the
 * `users` doc, so an operator in any billing state, staff, a resident, or an
 * account a partial deletion left without its doc can all reach it. The
 * password is re-checked at the final confirmation (AccountDeletionService).
 */
@Component({
  selector: 'app-delete-account',
  templateUrl: './delete-account.component.html',
  // Same page styles as my-account (.text, .sub-header, .button).
  styleUrls: ['../my-account/my-account.component.css'],
})
export class DeleteAccountComponent implements OnInit {
  readonly deletedItems = DELETED_ITEMS;
  readonly keptItems = KEPT_ITEMS;
  readonly otherEffects = OTHER_EFFECTS;
  readonly operatorWarning = OPERATOR_HOUSES_WARNING;
  readonly password = new FormControl('');

  checking = true;
  isOperator = false;
  confirming = false;
  deleting = false;
  signedOut = false;
  error = '';

  constructor(
    private authService: AuthService,
    private deletion: AccountDeletionService,
    private router: Router,
    @Inject(PLATFORM_ID) private platformId: Object,
  ) {}

  async ngOnInit(): Promise<void> {
    // The server render has no session (persistence is browser-local).
    if (!isPlatformBrowser(this.platformId)) return;
    const account = await this.authService.signedInAccount();
    if (!account) {
      this.toLogin();
      return;
    }
    this.isOperator = holdsSubscription(account);
    this.checking = false;
  }

  /** Sign-in comes back here (LoginComponent honors only this `next`). */
  private toLogin(): void {
    this.router.navigate(['/login'], { queryParams: { next: 'delete-account' } });
  }

  get canStart(): boolean {
    return !this.deleting && !!this.password.value;
  }

  start(): void {
    if (!this.canStart) return;
    this.error = '';
    this.confirming = true;
  }

  cancel(): void {
    this.confirming = false;
  }

  async confirm(): Promise<void> {
    if (this.deleting) return;
    this.deleting = true;
    this.error = '';
    try {
      await this.deletion.deleteMyAccount(this.password.value);
    } catch (err) {
      this.onFailure(err as Failure);
      return;
    }
    this.router.navigate(['/account-deleted']);
  }

  private onFailure(err: Failure): void {
    this.deleting = false;
    this.confirming = false;
    const code = codeOf(err);
    if (code === NOT_SIGNED_IN_CODE) {
      this.toLogin();
      return;
    }
    const known = this.knownMessage(err, code);
    // Wrong password, stale sign-in and the demo account are expected outcomes.
    if (!known || err?.details?.partial === true) {
      console.error('Account deletion failed', code || 'unknown');
    }
    if (WRONG_PASSWORD_CODES.includes(code)) this.password.setValue('');
    this.signedOut = code === DELETION_UNCONFIRMED_CODE;
    this.error = known || GENERIC_MESSAGE;
  }

  /** The message to show, or '' for the generic one. Never an arbitrary error message. */
  private knownMessage(err: Failure, code: string): string {
    if (WRONG_PASSWORD_CODES.includes(code)) return WRONG_PASSWORD_MESSAGE;
    if (code === 'auth/too-many-requests') return TOO_MANY_ATTEMPTS_MESSAGE;
    if (code === NO_PASSWORD_CODE) return NO_PASSWORD_MESSAGE;
    const message = typeof err?.message === 'string' ? err.message : '';
    if (!message) return '';
    if (code === DELETION_UNCONFIRMED_CODE) return message;
    if (SERVER_MESSAGE_CODES.includes(code)) return message;
    // The server's partial-failure text (PARTIAL_MESSAGE) is fixed; still only
    // trust it from the code the callable uses for it.
    if (code === 'internal' && err?.details?.partial === true) return message;
    return '';
  }
}
