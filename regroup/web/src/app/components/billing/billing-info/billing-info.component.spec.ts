import { async, ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { of } from 'rxjs';
import { BillingInfoComponent } from './billing-info.component';
import { AuthService } from 'src/app/services/auth/auth-service.service';
import { ModalService } from 'src/app/services/modal.service';
import { StripeService } from 'ngx-stripe';
import { AngularFireAnalytics } from '@angular/fire/analytics';

describe('BillingInfoComponent', () => {
  let component: BillingInfoComponent;
  let fixture: ComponentFixture<BillingInfoComponent>;

  beforeEach(async(() => {
    TestBed.configureTestingModule({
      imports: [ReactiveFormsModule],
      declarations: [BillingInfoComponent],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        { provide: AuthService, useValue: {} },
        {
          provide: ModalService,
          useValue: { disableConfirm: false, onConfirm: null },
        },
        {
          provide: StripeService,
          useValue: {
            elements: () => of({ create: () => ({ on: () => {}, mount: () => {} }) }),
          },
        },
        {
          provide: AngularFireAnalytics,
          useValue: { logEvent: () => Promise.resolve() },
        },
      ],
    }).compileComponents();
  }));

  beforeEach(() => {
    fixture = TestBed.createComponent(BillingInfoComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows a card error from createPaymentMethod and disables confirm', async () => {
    component.initialSubscription = true;
    component.setLoading = () => {};
    (component as any).stripeService = {
      stripe: {
        createPaymentMethod: () =>
          ({
            toPromise: () =>
              Promise.resolve({ error: { message: 'Your card number is incomplete.' } }),
          }) as any,
      },
    };
    component.stripeTest.get('name').setValue('Test User');

    await component.buy();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#card-errors').textContent).toContain(
      'Your card number is incomplete.',
    );
    expect((TestBed.inject(ModalService) as any).disableConfirm).toBe(true);
  });

  it('forwards houseType, tier, and billingInterval to subscribeOperator', async () => {
    const authService = TestBed.inject(AuthService) as any;
    authService.subscribeOperator = jasmine.createSpy('subscribeOperator').and.resolveTo({});
    authService.cachedDetails = { email: 'a@b.com' };
    authService.clearCachedDetails = () => {};
    component.houseType = 'traditional';
    component.tier = 'starter';
    component.billingInterval = 'year';
    component.initialSubscription = true;
    component.setLoading = () => {};
    component.setBillingCompleted = () => {};
    (component as any).stripeService = {
      stripe: {
        createPaymentMethod: () =>
          ({ toPromise: () => Promise.resolve({ paymentMethod: { id: 'pm_123' } }) }) as any,
      },
    };
    component.stripeTest.get('name').setValue('Test User');

    await component.buy();

    expect(authService.subscribeOperator).toHaveBeenCalledWith(
      component.user,
      'pm_123',
      'traditional',
      'starter',
      'year',
      // The 3-D Secure step, shown with Stripe.js if the bank asks for it.
      jasmine.any(Function),
    );
  });

  // S4: a new signup whose bank step failed keeps its account; the retry checks it out.
  it('retries as the kept account after a failed 3-D Secure step', async () => {
    const authService = TestBed.inject(AuthService) as any;
    const kept = { id: 'uid-new', email: 'a@b.com', subscriptionMetadata: { status: '' } };
    authService.subscribeOperator = jasmine.createSpy('subscribeOperator').and.rejectWith({
      message: 'We are unable to authenticate.',
      cardAuthenticationFailed: true,
      accountKept: true,
    });
    authService.subscribeExistingOperator = jasmine
      .createSpy('subscribeExistingOperator')
      .and.resolveTo({});
    authService.signedInAccount = jasmine.createSpy('signedInAccount').and.resolveTo(kept);
    authService.clearCachedDetails = () => {};
    component.initialSubscription = true;
    component.setLoading = () => {};
    component.setBillingCompleted = () => {};
    (component as any).stripeService = {
      stripe: {
        createPaymentMethod: () =>
          ({ toPromise: () => Promise.resolve({ paymentMethod: { id: 'pm_1' } }) }) as any,
      },
    };
    component.stripeTest.get('name').setValue('Test User');

    await component.buy();
    expect(component.existingAccount).toBe(true);
    expect(component.user as any).toBe(kept);

    await component.buy();
    expect(authService.subscribeOperator).toHaveBeenCalledTimes(1);
    expect(authService.subscribeExistingOperator.calls.mostRecent().args[0]).toBe(kept);
  });

  // XL-2: an ambiguous failure (no 3-D Secure) keeps the account too.
  it('retries as the kept account after a checkout that failed ambiguously', async () => {
    const authService = TestBed.inject(AuthService) as any;
    const kept = { id: 'uid-new', email: 'a@b.com', subscriptionMetadata: { status: '' } };
    authService.subscribeOperator = jasmine
      .createSpy('subscribeOperator')
      .and.rejectWith({ code: 'internal', message: 'internal', accountKept: true });
    authService.subscribeExistingOperator = jasmine
      .createSpy('subscribeExistingOperator')
      .and.resolveTo({});
    authService.signedInAccount = jasmine.createSpy('signedInAccount').and.resolveTo(kept);
    authService.clearCachedDetails = () => {};
    component.initialSubscription = true;
    component.setLoading = () => {};
    component.setBillingCompleted = () => {};
    (component as any).stripeService = {
      stripe: {
        createPaymentMethod: () =>
          ({ toPromise: () => Promise.resolve({ paymentMethod: { id: 'pm_1' } }) }) as any,
      },
    };
    component.stripeTest.get('name').setValue('Test User');

    await component.buy();
    expect(component.existingAccount).toBe(true);

    await component.buy();
    expect(authService.subscribeOperator).toHaveBeenCalledTimes(1);
    expect(authService.subscribeExistingOperator.calls.mostRecent().args[0]).toBe(kept);
  });

  // S4 review L-B: the kept account's session is gone, so a retry here would
  // try to create it again; the operator signs in instead.
  it('tells a kept signup with no session to sign in, with a link back to this plan', async () => {
    const authService = TestBed.inject(AuthService) as any;
    authService.subscribeOperator = jasmine.createSpy('subscribeOperator').and.rejectWith({
      code: 'functions/deadline-exceeded',
      message: 'deadline-exceeded',
      secondCallFailed: true,
      accountKept: true,
    });
    authService.signedInAccount = jasmine.createSpy('signedInAccount').and.resolveTo(null);
    authService.clearCachedDetails = () => {};
    const logged = spyOn(console, 'error');
    component.initialSubscription = true;
    component.houseType = 'traditional';
    component.tier = 'starter';
    component.billingInterval = 'year';
    component.setLoading = () => {};
    component.setBillingCompleted = () => {};
    (component as any).stripeService = {
      stripe: {
        createPaymentMethod: () =>
          ({ toPromise: () => Promise.resolve({ paymentMethod: { id: 'pm_1' } }) }) as any,
      },
    };
    component.stripeTest.get('name').setValue('Test User');

    await component.buy();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#card-errors').textContent).toContain(
      'Your account was created. Sign in to finish choosing a plan.',
    );
    expect(el.querySelector('[data-testid="sign-in-to-finish"]')).not.toBeNull();
    expect(component.signInQueryParams).toEqual({
      next: 'signup',
      houseType: 'traditional',
      tier: 'starter',
      period: 'year',
    });
    expect(component.existingAccount).toBe(false);
    expect(logged).toHaveBeenCalled();
  });

  // Launch P5 Task 9/11: the app has no WebView, so the page posts nothing to one.
  it('never calls ReactNativeWebView.postMessage after checkout', async () => {
    const postMessage = jasmine.createSpy('postMessage');
    (window as any).ReactNativeWebView = { postMessage };
    try {
      const authService = TestBed.inject(AuthService) as any;
      authService.subscribeOperator = jasmine.createSpy('subscribeOperator').and.resolveTo({});
      authService.cachedDetails = { email: 'a@rats-e2e.com' };
      authService.clearCachedDetails = jasmine.createSpy('clearCachedDetails');
      component.initialSubscription = true;
      component.setLoading = () => {};
      component.setBillingCompleted = () => {};
      (component as any).stripeService = {
        stripe: {
          createPaymentMethod: () =>
            ({ toPromise: () => Promise.resolve({ paymentMethod: { id: 'pm_123' } }) }) as any,
        },
      };
      component.stripeTest.get('name').setValue('Test User');
      await component.buy();
      expect(postMessage).not.toHaveBeenCalled();
      expect(authService.clearCachedDetails).toHaveBeenCalled();
    } finally {
      delete (window as any).ReactNativeWebView;
    }
  });

  describe('an existing, signed-in account (M9)', () => {
    let authService: any;
    const paysWithCard = () => {
      component.initialSubscription = true;
      component.existingAccount = true;
      component.houseType = 'traditional';
      component.tier = 'starter';
      component.setLoading = () => {};
      component.setBillingCompleted = jasmine.createSpy('setBillingCompleted');
      (component as any).stripeService = {
        stripe: {
          createPaymentMethod: () =>
            ({ toPromise: () => Promise.resolve({ paymentMethod: { id: 'pm_9' } }) }) as any,
        },
      };
      component.stripeTest.get('name').setValue('Test User');
    };

    beforeEach(() => {
      authService = TestBed.inject(AuthService) as any;
      authService.subscribeOperator = jasmine.createSpy('subscribeOperator');
      authService.subscribeExistingOperator = jasmine.createSpy('subscribeExistingOperator');
      authService.clearCachedDetails = () => {};
    });

    it('checks out the signed-in account, never the create-account path', async () => {
      authService.subscribeExistingOperator.and.resolveTo({});
      paysWithCard();
      await component.buy();
      expect(authService.subscribeExistingOperator).toHaveBeenCalledWith(
        component.user,
        'pm_9',
        'traditional',
        'starter',
        'month',
        jasmine.any(Function),
      );
      expect(authService.subscribeOperator).not.toHaveBeenCalled();
      expect(component.setBillingCompleted).toHaveBeenCalledWith(true);
    });

    it('shows the refusal from the server and links to my-account when the account has a plan', async () => {
      authService.subscribeExistingOperator.and.rejectWith({
        code: 'functions/failed-precondition',
        message: 'You already have a plan. Manage it from your account page.',
        details: { reason: 'plan-exists' },
      });
      paysWithCard();
      component.fromApp = true;
      await component.buy();
      fixture.detectChanges();

      const el: HTMLElement = fixture.nativeElement;
      expect(el.querySelector('#card-errors').textContent).toContain('You already have a plan');
      const link = el.querySelector('[data-testid="go-to-account"]');
      expect(link).not.toBeNull();
      expect(component.accountQueryParams).toEqual({ from: 'app' });
      expect(component.setBillingCompleted).not.toHaveBeenCalled();
    });

    it('points an ended plan to Reactivate', async () => {
      authService.subscribeExistingOperator.and.rejectWith({
        message: 'Your plan ended. Reactivate it from your account page.',
        details: { reason: 'plan-ended' },
      });
      paysWithCard();
      await component.buy();
      fixture.detectChanges();
      const link = fixture.nativeElement.querySelector('[data-testid="go-to-account"]');
      expect(link.textContent).toContain('Reactivate');
    });

    it('shows no account link for other failures, such as a declined card', async () => {
      authService.subscribeExistingOperator.and.rejectWith({ message: 'Your card was declined.' });
      paysWithCard();
      await component.buy();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('[data-testid="go-to-account"]')).toBeNull();
    });
  });
});
