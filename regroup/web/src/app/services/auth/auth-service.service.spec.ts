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

    // A declined card is refused before any subscription (failed-precondition).
    initializeSubscription.and.rejectWith(
      Object.assign(new Error('Your card was declined.'), { code: 'failed-precondition' }),
    );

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
    initializeSubscription.and.rejectWith(
      Object.assign(new Error('Your card was declined.'), { code: 'failed-precondition' }),
    );

    await expectAsync(
      service.subscribeOperator(user, 'pm_123', 'traditional', 'starter', 'month'),
    ).toBeRejectedWithError('Your card was declined.');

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
    initializeSubscription.and.rejectWith(
      Object.assign(new Error('invalid-argument'), { code: 'invalid-argument' }),
    );

    await expectAsync(
      service.subscribeOperator(user, 'pm_123', 'traditional', 'starter', 'month'),
    ).toBeRejectedWithError('invalid-argument');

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

  // XL-1 (D1a): the rules accept isSuperAdmin true only with a backing claim,
  // so a web signup writes it false. potentialSuperAdmin stays true: mobile and
  // portal route an operator with unfinished setup into the wizard on it.
  it('writes the new operator doc with isSuperAdmin false and potentialSuperAdmin true', async () => {
    const user = new User();
    user.email = 'new-operator@example.com';
    user.password = 'Sup3rSecret!';
    spyOn(service, 'createUserWithEmail').and.resolveTo({
      uid: 'uid-op',
      emailVerified: true,
    } as any);
    const create = spyOn(service, 'create').and.resolveTo(undefined);
    initializeSubscription.and.resolveTo({ status: 'trialing' });

    await service.subscribeOperator(user, 'pm_1', 'traditional', 'starter', 'month');

    expect(create).toHaveBeenCalledTimes(1);
    const [written, id] = create.calls.mostRecent().args as [User, string];
    expect(id).toBe('uid-op');
    expect(written).toEqual(
      jasmine.objectContaining({
        isSuperAdmin: false,
        potentialSuperAdmin: true,
        // As before the review: createSuperAdmin's value.
        emailVerified: true,
        isAdmin: false,
        isGuest: false,
        houseId: '',
        password: null,
      }),
    );
    expect(written.subscriptionMetadata.status).toBe('');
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

  // XL-2: deleteAccount cancels only a subscription the record names, so a new
  // signup is deleted only when the server proved no subscription was made.
  // The Auth user is created before users/{uid}; a refused or failed doc write
  // must not leave an Auth user with no doc (the email would be stuck: signup
  // says it is in use, sign-in finds no account record).
  describe('a failed users doc write at signup', () => {
    const newSignup = () => {
      const user = new User();
      user.email = 'doc-write-fails@example.com';
      user.password = 'Sup3rSecret!';
      return user;
    };

    it('deletes the new Auth user, signs out and rethrows, before any checkout', async () => {
      const authUserDelete = jasmine.createSpy('authUserDelete').and.resolveTo(undefined);
      spyOn(service, 'createUserWithEmail').and.resolveTo({
        uid: 'uid-new',
        emailVerified: false,
        delete: authUserDelete,
      } as any);
      const refused = { code: 'permission-denied', message: 'Missing or insufficient permissions.' };
      spyOn(service, 'create').and.rejectWith(refused);
      spyOn(console, 'error');

      await expectAsync(
        service.subscribeOperator(newSignup(), 'pm_1', 'traditional', 'starter', 'month'),
      ).toBeRejectedWith(refused);

      expect(authUserDelete).toHaveBeenCalledTimes(1);
      expect(signOut).toHaveBeenCalled();
      expect(initializeSubscription).not.toHaveBeenCalled();
      expect(deleteAccount).not.toHaveBeenCalled();
      expect(service.user).toBeFalsy();
    });

    it('still signs out and rethrows the write error when the Auth delete fails', async () => {
      const authUserDelete = jasmine
        .createSpy('authUserDelete')
        .and.rejectWith({ code: 'auth/network-request-failed' });
      spyOn(service, 'createUserWithEmail').and.resolveTo({
        uid: 'uid-new',
        emailVerified: false,
        delete: authUserDelete,
      } as any);
      const failed = { code: 'unavailable', message: 'offline' };
      spyOn(service, 'create').and.rejectWith(failed);
      const logged = spyOn(console, 'error');

      await expectAsync(
        service.subscribeOperator(newSignup(), 'pm_1', 'traditional', 'starter', 'month'),
      ).toBeRejectedWith(failed);

      expect(authUserDelete).toHaveBeenCalled();
      expect(signOut).toHaveBeenCalled();
      expect(initializeSubscription).not.toHaveBeenCalled();
      // Codes only: no email or uid in the log.
      for (const args of logged.calls.allArgs()) {
        expect(JSON.stringify(args)).not.toContain('doc-write-fails@example.com');
      }
    });
  });

  describe('ambiguous checkout failures keep a new signup (XL-2)', () => {
    const ambiguous: Array<{ code?: string; message: string }> = [
      // A Stripe timeout or 5xx after the create, or records not written.
      { code: 'internal', message: 'internal' },
      { code: 'functions/internal', message: 'internal' },
      // The client gave up or lost the response while the server ran on.
      { code: 'deadline-exceeded', message: 'deadline-exceeded' },
      { code: 'unavailable', message: 'unavailable' },
      { message: 'no code' },
    ];
    for (const failure of ambiguous) {
      it(`keeps the account, signed in and tagged, for ${failure.code || 'an error with no code'}`, async () => {
        const signup = new User();
        signup.email = 'maybe-billed@example.com';
        spyOn(service as any, 'createUser').and.resolveTo({ ...signup, id: 'uid-amb' } as User);
        initializeSubscription.and.rejectWith({ ...failure, details: { x: 1 } });

        await expectAsync(
          service.subscribeOperator(signup, 'pm_1', 'traditional', 'starter', 'month'),
        ).toBeRejectedWith({
          code: failure.code,
          message: failure.message,
          details: { x: 1 },
          accountKept: true,
        });
        expect(deleteAccount).not.toHaveBeenCalled();
        expect(signOut).not.toHaveBeenCalled();
      });
    }

    for (const code of ['failed-precondition', 'functions/failed-precondition', 'aborted', 'permission-denied', 'unauthenticated']) {
      it(`still removes the new signup for a refusal before any subscription (${code})`, async () => {
        const signup = new User();
        signup.email = 'refused@example.com';
        spyOn(service as any, 'createUser').and.resolveTo({ ...signup, id: 'uid-ref' } as User);
        const refused = { code, message: 'Refused.' };
        initializeSubscription.and.rejectWith(refused);

        await expectAsync(
          service.subscribeOperator(signup, 'pm_1', 'traditional', 'starter', 'month'),
        ).toBeRejectedWith(refused);
        expect(deleteAccount).toHaveBeenCalled();
        expect(signOut).toHaveBeenCalled();
      });
    }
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
      const declined = { code: 'failed-precondition', message: 'Your card was declined.' };
      initializeSubscription.and.rejectWith(declined);

      await expectAsync(
        service.subscribeOperator(signup, 'pm_1', 'traditional', 'starter', 'month', jasmine.createSpy()),
      ).toBeRejectedWith(declined);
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
