import { TestBed } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { AngularFirestore } from '@angular/fire/firestore';
import { AngularFireAuth } from '@angular/fire/auth';
import { CloudFunctionService } from '../functions/cloud-function.service';
import { AuthService } from './auth-service.service';
import { User } from 'src/app/entities/User';

describe('AuthServiceService', () => {
  let service: AuthService;
  let initializeSubscription: jasmine.Spy;
  let deleteAccount: jasmine.Spy;
  let signOut: jasmine.Spy;
  let deleteDoc: jasmine.Spy;
  let currentUserDelete: jasmine.Spy;
  let currentUser: { uid: string; delete: jasmine.Spy } | null;
  // What onAuthStateChanged reports first (autoLogin / signedInAccount).
  let authState: { uid: string; email: string; isAnonymous: boolean } | null;

  beforeEach(() => {
    initializeSubscription = jasmine.createSpy('initializeSubscription');
    deleteAccount = jasmine.createSpy('deleteAccount').and.resolveTo({ deleted: true });
    signOut = jasmine.createSpy('signOut').and.resolveTo(undefined);
    deleteDoc = jasmine
      .createSpy('delete')
      .and.callFake(() => Promise.resolve({ delete: () => Promise.resolve() }));
    currentUser = null;
    authState = null;

    TestBed.configureTestingModule({
      imports: [ReactiveFormsModule],
      providers: [
        {
          provide: AngularFirestore,
          useValue: {
            collection: () => ({
              doc: () => ({
                get: deleteDoc,
                delete: () => Promise.resolve(),
                valueChanges: () => ({ subscribe: () => {} }),
              }),
              valueChanges: () => ({ subscribe: () => {} }),
              snapshotChanges: () => ({ pipe: () => ({ subscribe: () => {} }) }),
            }),
          },
        },
        {
          provide: AngularFireAuth,
          useValue: {
            get currentUser() {
              return Promise.resolve(currentUser);
            },
            signOut,
            // Async like Firebase: autoLogin reads its unsubscribe inside the callback.
            onAuthStateChanged: (cb: (u: unknown) => void) => {
              setTimeout(() => cb(authState));
              return () => undefined;
            },
          },
        },
        {
          provide: CloudFunctionService,
          useValue: { initializeSubscription, deleteAccount },
        },
      ],
    });
    service = TestBed.inject(AuthService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('cleans up the orphaned Auth user and Firestore doc when subscription init fails, then rethrows', async () => {
    const user = new User();
    user.email = 'retry-me@example.com';
    user.password = 'Sup3rSecret!';

    const createdUser = { ...user, id: 'uid-123' } as User;
    spyOn(service as any, 'createUser').and.resolveTo(createdUser);
    const deleteSpy = spyOn(service, 'delete').and.resolveTo(undefined);
    currentUserDelete = jasmine.createSpy('delete').and.resolveTo(undefined);
    currentUser = { uid: 'uid-123', delete: currentUserDelete };

    initializeSubscription.and.rejectWith(new Error('Your card was declined.'));

    await expectAsync(
      service.subscribeOperator(user, 'pm_123', 'traditional', 'starter', 'month'),
    ).toBeRejectedWithError('Your card was declined.');

    // The server removes both, cancelling any subscription it recorded.
    expect(deleteAccount).toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(currentUserDelete).not.toHaveBeenCalled();
  });

  it('keeps the account and signs out when the server cleanup fails', async () => {
    const user = new User();
    user.email = 'timed-out@example.com';
    const createdUser = { ...user, id: 'uid-789' } as User;
    spyOn(service as any, 'createUser').and.resolveTo(createdUser);
    const deleteSpy = spyOn(service, 'delete').and.resolveTo(undefined);
    currentUserDelete = jasmine.createSpy('delete').and.resolveTo(undefined);
    currentUser = { uid: 'uid-789', delete: currentUserDelete };
    // A transient Stripe failure while cancelling: the subscription may be live.
    deleteAccount.and.rejectWith({ code: 'functions/internal', message: 'Try again.' });
    initializeSubscription.and.rejectWith(new Error('deadline-exceeded'));

    await expectAsync(
      service.subscribeOperator(user, 'pm_123', 'traditional', 'starter', 'month'),
    ).toBeRejectedWithError('deadline-exceeded');

    expect(signOut).toHaveBeenCalled();
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(currentUserDelete).not.toHaveBeenCalled();
  });

  it('keeps the account when the server cannot confirm the subscription is cancelled', async () => {
    const user = new User();
    user.email = 'unverified@example.com';
    const createdUser = { ...user, id: 'uid-321' } as User;
    spyOn(service as any, 'createUser').and.resolveTo(createdUser);
    const deleteSpy = spyOn(service, 'delete').and.resolveTo(undefined);
    currentUserDelete = jasmine.createSpy('delete').and.resolveTo(undefined);
    currentUser = { uid: 'uid-321', delete: currentUserDelete };
    deleteAccount.and.rejectWith({
      code: 'functions/failed-precondition',
      message: 'has not been cancelled',
    });
    initializeSubscription.and.rejectWith(new Error('internal'));

    await expectAsync(
      service.subscribeOperator(user, 'pm_123', 'traditional', 'starter', 'month'),
    ).toBeRejectedWithError('internal');

    expect(deleteSpy).not.toHaveBeenCalled();
    expect(currentUserDelete).not.toHaveBeenCalled();
  });

  it('does not attempt cleanup when subscription init succeeds', async () => {
    const user = new User();
    user.email = 'happy-path@example.com';
    const createdUser = { ...user, id: 'uid-456' } as User;
    spyOn(service as any, 'createUser').and.resolveTo(createdUser);
    const deleteSpy = spyOn(service, 'delete').and.resolveTo(undefined);
    initializeSubscription.and.resolveTo({ status: 'trialing' });

    const result = await service.subscribeOperator(
      user,
      'pm_123',
      'traditional',
      'starter',
      'month',
    );

    expect(result).toEqual(createdUser);
    expect(deleteSpy).not.toHaveBeenCalled();
  });

  it('does not attempt cleanup when Auth user creation itself fails', async () => {
    const user = new User();
    user.email = 'never-created@example.com';
    spyOn(service as any, 'createUser').and.rejectWith(new Error('Email already in use.'));
    const deleteSpy = spyOn(service, 'delete').and.resolveTo(undefined);

    await expectAsync(
      service.subscribeOperator(user, 'pm_123', 'traditional', 'starter', 'month'),
    ).toBeRejectedWithError('Email already in use.');

    expect(deleteSpy).not.toHaveBeenCalled();
    expect(initializeSubscription).not.toHaveBeenCalled();
  });

  describe('signed-in checkout for an existing account (M9)', () => {
    it('finds no account when signed out, or signed in anonymously', async () => {
      expect(await service.signedInAccount()).toBeNull();
      authState = { uid: 'anon-1', email: null, isAnonymous: true };
      expect(await service.signedInAccount()).toBeNull();
    });

    it('returns the stored record, with the id and email from Auth', async () => {
      authState = { uid: 'uid-9', email: 'op@example.com', isAnonymous: false };
      const stored = { ...new User(), firstName: 'Ann', email: '' } as User;
      spyOn(service, 'getUser').and.resolveTo(stored);
      const account = await service.signedInAccount();
      expect(account).toEqual(
        jasmine.objectContaining({
          id: 'uid-9',
          uid: 'uid-9',
          email: 'op@example.com',
          firstName: 'Ann',
        }),
      );
    });

    it('subscribes the existing account without creating one', async () => {
      const createUser = spyOn(service as any, 'createUser');
      const user = { ...new User(), id: 'uid-9', email: 'op@example.com' } as User;
      initializeSubscription.and.resolveTo({ id: 'uid-9', claimGranted: true });

      await service.subscribeExistingOperator(user, 'pm_1', 'traditional', 'starter', 'year');

      expect(initializeSubscription).toHaveBeenCalledWith(
        user,
        'pm_1',
        'traditional',
        'starter',
        'year',
      );
      expect(createUser).not.toHaveBeenCalled();
    });

    it('never deletes or signs out the existing account when checkout fails', async () => {
      const user = { ...new User(), id: 'uid-9', email: 'op@example.com' } as User;
      const refusal = { code: 'functions/failed-precondition', details: { reason: 'plan-exists' } };
      initializeSubscription.and.rejectWith(refusal);

      await expectAsync(
        service.subscribeExistingOperator(user, 'pm_1', 'traditional', 'starter'),
      ).toBeRejectedWith(refusal);

      expect(deleteAccount).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });
  });

  describe('3-D Secure at checkout (S4)', () => {
    const step = {
      code: 'functions/failed-precondition',
      message: 'Your bank needs you to confirm this card before your plan can start.',
      details: {
        reason: 'card-authentication-required',
        setupIntentId: 'seti_1',
        clientSecret: 'seti_1_secret_x',
      },
    };
    const user = { ...new User(), id: 'uid-9', email: 'op@example.com' } as User;

    it('shows the bank step, then checks out again with the authenticated SetupIntent', async () => {
      initializeSubscription.and.returnValues(
        Promise.reject(step),
        Promise.resolve({ id: 'uid-9' }),
      );
      const authenticate = jasmine.createSpy('authenticate').and.resolveTo(undefined);

      await service.subscribeExistingOperator(
        user,
        'pm_1',
        'traditional',
        'starter',
        'month',
        authenticate,
      );

      expect(authenticate).toHaveBeenCalledWith('seti_1_secret_x');
      expect(initializeSubscription.calls.allArgs()).toEqual([
        [user, 'pm_1', 'traditional', 'starter', 'month'],
        [user, 'pm_1', 'traditional', 'starter', 'month', 'seti_1'],
      ]);
    });

    it('does not check out again when the bank step fails, and keeps the existing account', async () => {
      initializeSubscription.and.rejectWith(step);
      const failed = { message: 'We are unable to authenticate your payment method.' };
      const authenticate = jasmine.createSpy('authenticate').and.rejectWith(failed);

      await expectAsync(
        service.subscribeExistingOperator(
          user,
          'pm_1',
          'traditional',
          'starter',
          'month',
          authenticate,
        ),
      ).toBeRejectedWith({ ...failed, cardAuthenticationFailed: true });

      expect(initializeSubscription).toHaveBeenCalledTimes(1);
      expect(deleteAccount).not.toHaveBeenCalled();
    });

    it('keeps a new signup, signed in, when the bank step fails: no subscription can exist', async () => {
      const signup = new User();
      signup.email = 'new@example.com';
      spyOn(service as any, 'createUser').and.resolveTo({ ...signup, id: 'uid-new' } as User);
      initializeSubscription.and.rejectWith(step);
      const authenticate = jasmine.createSpy('authenticate').and.rejectWith({ message: 'no' });

      await expectAsync(
        service.subscribeOperator(signup, 'pm_1', 'traditional', 'starter', 'month', authenticate),
      ).toBeRejectedWith(jasmine.objectContaining({ message: 'no', accountKept: true }));

      expect(initializeSubscription).toHaveBeenCalledTimes(1);
      expect(deleteAccount).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it('S4 review: keeps a new signup when the second call fails too: a subscription may exist unrecorded', async () => {
      // deleteAccount would refuse a sign-in older than 300 s after a long bank
      // step, and wouldn't cancel a subscription a dropped response left unrecorded.
      const signup = new User();
      signup.email = 'new2@example.com';
      spyOn(service as any, 'createUser').and.resolveTo({ ...signup, id: 'uid-new2' } as User);
      const dropped = { code: 'functions/deadline-exceeded', message: 'deadline-exceeded', details: { x: 1 } };
      initializeSubscription.and.returnValues(Promise.reject(step), Promise.reject(dropped));
      const authenticate = jasmine.createSpy('authenticate').and.resolveTo(undefined);

      await expectAsync(
        service.subscribeOperator(signup, 'pm_1', 'traditional', 'starter', 'month', authenticate),
      ).toBeRejectedWith({ ...dropped, secondCallFailed: true, accountKept: true });

      expect(initializeSubscription).toHaveBeenCalledTimes(2);
      expect(deleteAccount).not.toHaveBeenCalled();
      expect(signOut).not.toHaveBeenCalled();
    });

    it('passes a failed second call on with its code, message and details, tagged', async () => {
      const refused = {
        code: 'functions/failed-precondition',
        message: 'You already have a plan. Manage it from your account page.',
        details: { reason: 'plan-exists' },
      };
      initializeSubscription.and.returnValues(Promise.reject(step), Promise.reject(refused));
      const authenticate = jasmine.createSpy('authenticate').and.resolveTo(undefined);

      await expectAsync(
        service.subscribeExistingOperator(user, 'pm_1', 'traditional', 'starter', 'month', authenticate),
      ).toBeRejectedWith({ ...refused, secondCallFailed: true });
      expect(deleteAccount).not.toHaveBeenCalled();
    });

    it('still removes a new signup when a checkout with no bank step fails', async () => {
      const signup = new User();
      signup.email = 'new3@example.com';
      spyOn(service as any, 'createUser').and.resolveTo({ ...signup, id: 'uid-new3' } as User);
      initializeSubscription.and.rejectWith({ message: 'Your card was declined.' });

      await expectAsync(
        service.subscribeOperator(signup, 'pm_1', 'traditional', 'starter', 'month', jasmine.createSpy()),
      ).toBeRejectedWith({ message: 'Your card was declined.' });
      expect(deleteAccount).toHaveBeenCalled();
    });

    it("keeps the message of an Error the bank step throws", async () => {
      initializeSubscription.and.rejectWith(step);
      const authenticate = jasmine
        .createSpy('authenticate')
        .and.rejectWith(new Error('Stripe.js failed to load the challenge.'));

      await expectAsync(
        service.subscribeExistingOperator(user, 'pm_1', 'traditional', 'starter', 'month', authenticate),
      ).toBeRejectedWith(
        jasmine.objectContaining({
          message: 'Stripe.js failed to load the challenge.',
          cardAuthenticationFailed: true,
        }),
      );
    });

    it('passes the refusal through when no authenticator is given', async () => {
      initializeSubscription.and.rejectWith(step);

      await expectAsync(
        service.subscribeExistingOperator(user, 'pm_1', 'traditional', 'starter'),
      ).toBeRejectedWith(step);
      expect(initializeSubscription).toHaveBeenCalledTimes(1);
    });
  });
});
