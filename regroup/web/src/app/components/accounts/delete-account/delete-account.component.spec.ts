import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA, PLATFORM_ID } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { DeleteAccountComponent } from './delete-account.component';
import { AuthService } from 'src/app/services/auth/auth-service.service';
import {
  AccountDeletionService,
  DELETION_UNCONFIRMED_CODE,
  NOT_SIGNED_IN_CODE,
  NO_PASSWORD_CODE,
} from 'src/app/services/auth/account-deletion.service';

/**
 * Web account deletion (owner request 2026-11-29): any signed-in account
 * (operator in any billing state, staff, resident) can delete itself from
 * /delete-account. Runs locally: npm test -- --watch=false
 *   --browsers=ChromeHeadless --include=src/app/components/accounts/delete-account
 */
describe('DeleteAccountComponent', () => {
  let fixture: ComponentFixture<DeleteAccountComponent>;
  let component: DeleteAccountComponent;
  let deleteMyAccount: jasmine.Spy;
  let signedInAccount: jasmine.Spy;
  let router: Router;

  const setup = (opts: { platform?: string; account?: any } = {}) => {
    deleteMyAccount = jasmine.createSpy('deleteMyAccount').and.resolveTo();
    signedInAccount = jasmine
      .createSpy('signedInAccount')
      .and.resolveTo('account' in opts ? opts.account : { id: 'u1' });
    TestBed.configureTestingModule({
      // The app module imports both form modules.
      imports: [FormsModule, ReactiveFormsModule, RouterTestingModule],
      declarations: [DeleteAccountComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: AuthService, useValue: { signedInAccount } },
        { provide: AccountDeletionService, useValue: { deleteMyAccount } },
        { provide: PLATFORM_ID, useValue: opts.platform || 'browser' },
      ],
    });
    router = TestBed.inject(Router);
    spyOn(router, 'navigate').and.resolveTo(true);
    fixture = TestBed.createComponent(DeleteAccountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    tick();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const q = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const typePassword = (el: HTMLElement, value: string) => {
    const input = q(el, 'delete-password') as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };
  const confirmDeletion = (el: HTMLElement) => {
    typePassword(el, 'Secret123');
    q(el, 'delete-start').click();
    fixture.detectChanges();
    q(el, 'delete-confirm').click();
    tick();
    fixture.detectChanges();
  };

  it('does nothing in the server render (no session there)', fakeAsync(() => {
    setup({ platform: 'server' });
    expect(signedInAccount).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  }));

  it('sends a visitor with no signed-in account to /login', fakeAsync(() => {
    setup({ account: null });
    expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { next: 'delete-account' } });
  }));

  it('says what is deleted and what the house keeps', fakeAsync(() => {
    const el = setup();
    expect(q(el, 'deleted-items').textContent).toContain('Direct messages you sent');
    expect(q(el, 'kept-items').textContent).toContain('rent and payment history');
    expect(q(el, 'kept-items').textContent).toContain('contact, recovery, health, legal');
    expect(el.textContent).toContain('cannot be undone');
  }));

  // operatorRecords.ts closes every house the operator owns; the paywall then
  // gives its residents the limited view. The web can't list owned houses (the
  // rules deny that query), so "operator" is the server's hasSubscription test.
  it('warns an operator that their houses close, and not a resident', fakeAsync(() => {
    const operator = setup({
      account: { id: 'op1', subscriptionMetadata: { status: 'canceled', customerId: 'cus_1', subscriptionId: '' } },
    });
    expect(q(operator, 'operator-warning').textContent).toContain('closes the houses you own');
    TestBed.resetTestingModule();
    // signedInAccount() always fills subscriptionMetadata, with empty ids for a resident.
    const resident = setup({
      account: { id: 'res1', subscriptionMetadata: { status: '', customerId: '', subscriptionId: '' } },
    });
    expect(q(resident, 'operator-warning')).toBeNull();
  }));

  it('needs the password before it can start, and asks for confirmation before deleting', fakeAsync(() => {
    const el = setup();
    expect((q(el, 'delete-start') as HTMLButtonElement).disabled).toBe(true);
    typePassword(el, 'Secret123');
    expect((q(el, 'delete-start') as HTMLButtonElement).disabled).toBe(false);
    q(el, 'delete-start').click();
    fixture.detectChanges();
    expect(q(el, 'delete-confirm-dialog').getAttribute('role')).toBe('alertdialog');
    expect(deleteMyAccount).not.toHaveBeenCalled();
  }));

  it('Cancel closes the confirmation without deleting', fakeAsync(() => {
    const el = setup();
    typePassword(el, 'Secret123');
    q(el, 'delete-start').click();
    fixture.detectChanges();
    q(el, 'delete-cancel').click();
    fixture.detectChanges();
    expect(q(el, 'delete-confirm-dialog')).toBeNull();
    expect(deleteMyAccount).not.toHaveBeenCalled();
  }));

  it('deletes with the typed password and lands on /account-deleted', fakeAsync(() => {
    const el = setup();
    confirmDeletion(el);
    expect(deleteMyAccount).toHaveBeenCalledWith('Secret123');
    expect(router.navigate).toHaveBeenCalledWith(['/account-deleted']);
  }));

  it('a second click while deleting does not call again', fakeAsync(() => {
    const el = setup();
    deleteMyAccount.and.returnValue(new Promise(() => undefined));
    typePassword(el, 'Secret123');
    q(el, 'delete-start').click();
    fixture.detectChanges();
    component.confirm();
    component.confirm();
    tick();
    expect(deleteMyAccount).toHaveBeenCalledTimes(1);
  }));

  describe('failures', () => {
    const failWith = (err: any) => {
      const el = setup();
      deleteMyAccount.and.rejectWith(err);
      spyOn(console, 'error');
      confirmDeletion(el);
      return el;
    };

    it('wrong password: says so, clears the field, stays on the page', fakeAsync(() => {
      const el = failWith({ code: 'auth/wrong-password' });
      expect(q(el, 'delete-error').textContent).toContain('That password is incorrect.');
      expect((q(el, 'delete-password') as HTMLInputElement).value).toBe('');
      expect(router.navigate).not.toHaveBeenCalledWith(['/account-deleted']);
    }));

    it('stale sign-in or unverifiable billing (failed-precondition): shows the server message', fakeAsync(() => {
      const el = failWith({
        code: 'failed-precondition',
        message: "We couldn't confirm your Regroup subscription with our payment provider.",
      });
      expect(q(el, 'delete-error').textContent).toContain("We couldn't confirm your Regroup subscription");
    }));

    it('the demo account (permission-denied): shows the server message', fakeAsync(() => {
      const el = failWith({ code: 'functions/permission-denied', message: "The demo account can't be deleted." });
      expect(q(el, 'delete-error').textContent).toContain("The demo account can't be deleted.");
    }));

    it('partial failure (internal, details.partial): shows the server message and allows a retry', fakeAsync(() => {
      const el = failWith({
        code: 'internal',
        message: 'Part of your account was already removed. Please try again.',
        details: { partial: true },
      });
      expect(q(el, 'delete-error').textContent).toContain('Part of your account was already removed');
      expect(q(el, 'delete-password')).not.toBeNull();
    }));

    it('details.partial on any code but internal is not trusted for its message', fakeAsync(() => {
      const el = failWith({ code: 'unavailable', message: 'raw upstream text', details: { partial: true } });
      expect(q(el, 'delete-error').textContent).toContain("We couldn't delete your account. Try again.");
    }));

    it('any other internal error: the generic message, never the raw one', fakeAsync(() => {
      const el = failWith({ code: 'internal', message: 'stack trace for res@rats-e2e.com' });
      expect(q(el, 'delete-error').textContent).toContain("We couldn't delete your account. Try again.");
      expect(el.textContent).not.toContain('res@rats-e2e.com');
    }));

    it('renders a server message as text, never as HTML', fakeAsync(() => {
      const el = failWith({ code: 'failed-precondition', message: '<img src=x onerror=alert(1)><b>bold</b>' });
      expect(q(el, 'delete-error').querySelector('img, b')).toBeNull();
      expect(q(el, 'delete-error').textContent).toContain('<b>bold</b>');
    }));

    it('no password sign-in: points to support', fakeAsync(() => {
      const el = failWith({ code: NO_PASSWORD_CODE });
      expect(q(el, 'delete-error').textContent).toContain('admin@regroup-app.com');
    }));

    it('unconfirmed: signed out, so the form goes and a sign-in link shows', fakeAsync(() => {
      const el = failWith({ code: DELETION_UNCONFIRMED_CODE, message: "We couldn't confirm your account was deleted." });
      expect(q(el, 'delete-error').textContent).toContain("We couldn't confirm your account was deleted.");
      expect(q(el, 'delete-password')).toBeNull();
      expect(q(el, 'delete-sign-in').getAttribute('href')).toBe('/login?next=delete-account');
    }));

    it('signed out meanwhile: back to /login', fakeAsync(() => {
      failWith({ code: NOT_SIGNED_IN_CODE });
      expect(router.navigate).toHaveBeenCalledWith(['/login'], { queryParams: { next: 'delete-account' } });
    }));
  });
});
