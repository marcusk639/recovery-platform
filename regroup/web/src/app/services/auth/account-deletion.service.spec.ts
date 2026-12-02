import { TestBed } from '@angular/core/testing';
import { AngularFireAuth } from '@angular/fire/auth';
import {
  AccountDeletionService,
  DELETION_UNCONFIRMED_CODE,
  NOT_SIGNED_IN_CODE,
  NO_PASSWORD_CODE,
} from './account-deletion.service';
import { AuthService } from './auth-service.service';
import { CloudFunctionService } from '../functions/cloud-function.service';

/**
 * The web half of in-app account deletion (owner request 2026-11-29), mirroring
 * mobile services/account.ts: the deleteAccount callable needs a sign-in at most
 * 300 s old, so the password is re-checked first, every time, and nothing reaches
 * the callable without it.
 *
 * Runs locally: npm test -- --watch=false --browsers=ChromeHeadless
 *   --include=src/app/services/auth/account-deletion.service.spec.ts
 */
describe('AccountDeletionService', () => {
  let service: AccountDeletionService;
  let currentUser: any;
  let deleteAccount: jasmine.Spy;
  let signOut: jasmine.Spy;
  let authService: { user: any };
  const order: string[] = [];

  const authUser = (overrides: any = {}) => ({
    email: 'res@rats-e2e.com',
    isAnonymous: false,
    providerData: [{ providerId: 'password' }],
    reauthenticateWithCredential: jasmine
      .createSpy('reauthenticateWithCredential')
      .and.callFake(async () => order.push('reauth')),
    getIdToken: jasmine.createSpy('getIdToken').and.callFake(async () => order.push('token')),
    reload: jasmine.createSpy('reload').and.resolveTo(),
    ...overrides,
  });

  const setup = (user: any) => {
    currentUser = user;
    order.length = 0;
    deleteAccount = jasmine
      .createSpy('deleteAccount')
      .and.callFake(async () => (order.push('callable'), { deleted: true }));
    signOut = jasmine.createSpy('signOut').and.callFake(async () => order.push('signOut'));
    authService = { user: { id: 'u1' } };
    TestBed.configureTestingModule({
      providers: [
        { provide: AngularFireAuth, useValue: { currentUser: Promise.resolve(user), signOut } },
        { provide: CloudFunctionService, useValue: { deleteAccount } },
        { provide: AuthService, useValue: authService },
      ],
    });
    service = TestBed.inject(AccountDeletionService);
    spyOn(service as any, 'credentialFor').and.callFake((email: string, password: string) => ({
      email,
      password,
    }));
  };

  it('re-authenticates with the password, refreshes the token, then calls deleteAccount and signs out', async () => {
    setup(authUser());
    await service.deleteMyAccount('Secret123');
    expect((service as any).credentialFor).toHaveBeenCalledWith('res@rats-e2e.com', 'Secret123');
    expect(currentUser.reauthenticateWithCredential).toHaveBeenCalledWith({
      email: 'res@rats-e2e.com',
      password: 'Secret123',
    });
    expect(currentUser.getIdToken).toHaveBeenCalledWith(true);
    expect(order).toEqual(['reauth', 'token', 'callable', 'signOut']);
    expect(authService.user).toBeNull();
  });

  it('never calls deleteAccount when the password is wrong', async () => {
    setup(
      authUser({
        reauthenticateWithCredential: jasmine
          .createSpy('reauth')
          .and.rejectWith({ code: 'auth/wrong-password' }),
      }),
    );
    await expectAsync(service.deleteMyAccount('nope')).toBeRejectedWith(
      jasmine.objectContaining({ code: 'auth/wrong-password' }),
    );
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('refuses with no signed-in account, or an anonymous one, before any call', async () => {
    setup(null);
    await expectAsync(service.deleteMyAccount('x')).toBeRejectedWith(
      jasmine.objectContaining({ code: NOT_SIGNED_IN_CODE }),
    );
    TestBed.resetTestingModule();
    setup(authUser({ isAnonymous: true, email: null }));
    await expectAsync(service.deleteMyAccount('x')).toBeRejectedWith(
      jasmine.objectContaining({ code: NOT_SIGNED_IN_CODE }),
    );
    expect(currentUser.reauthenticateWithCredential).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('refuses an account with no password sign-in (it cannot re-authenticate here)', async () => {
    setup(authUser({ providerData: [{ providerId: 'google.com' }] }));
    await expectAsync(service.deleteMyAccount('x')).toBeRejectedWith(
      jasmine.objectContaining({ code: NO_PASSWORD_CODE }),
    );
    expect(currentUser.reauthenticateWithCredential).not.toHaveBeenCalled();
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it('passes a callable error through and stays signed in when the account still exists', async () => {
    setup(authUser());
    const err = { code: 'internal', message: 'Part of your account…', details: { partial: true } };
    deleteAccount.and.rejectWith(err);
    await expectAsync(service.deleteMyAccount('Secret123')).toBeRejectedWith(err);
    expect(currentUser.reload).toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(authService.user).toEqual({ id: 'u1' });
  });

  it('resolves as deleted when the response was lost but the account is confirmed gone', async () => {
    setup(authUser({ reload: jasmine.createSpy('reload').and.rejectWith({ code: 'auth/user-not-found' }) }));
    deleteAccount.and.rejectWith({ code: 'deadline-exceeded' });
    await service.deleteMyAccount('Secret123');
    expect(signOut).toHaveBeenCalled();
    expect(authService.user).toBeNull();
  });

  it('treats a re-auth "user not found" as an earlier deletion that succeeded', async () => {
    setup(
      authUser({
        reauthenticateWithCredential: jasmine
          .createSpy('reauth')
          .and.rejectWith({ code: 'auth/user-not-found' }),
        reload: jasmine.createSpy('reload').and.rejectWith({ code: 'auth/user-not-found' }),
      }),
    );
    await service.deleteMyAccount('Secret123');
    expect(deleteAccount).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
  });

  it('signs out and reports "unconfirmed" when it cannot tell whether the account is gone', async () => {
    setup(
      authUser({ reload: jasmine.createSpy('reload').and.rejectWith({ code: 'auth/user-token-expired' }) }),
    );
    deleteAccount.and.rejectWith({ code: 'unavailable' });
    await expectAsync(service.deleteMyAccount('Secret123')).toBeRejectedWith(
      jasmine.objectContaining({ code: DELETION_UNCONFIRMED_CODE }),
    );
    expect(signOut).toHaveBeenCalled();
    expect(authService.user).toBeNull();
  });

  it('a failed sign-out after deletion does not turn success into failure', async () => {
    setup(authUser());
    signOut.and.rejectWith({ code: 'auth/network-request-failed' });
    spyOn(console, 'error');
    await service.deleteMyAccount('Secret123');
    expect(deleteAccount).toHaveBeenCalled();
    expect(authService.user).toBeNull();
  });
});
