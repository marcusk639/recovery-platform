import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { of, throwError } from 'rxjs';
import { PlanReactivateComponent } from './plan-reactivate.component';
import { CloudFunctionService } from 'src/app/services/functions/cloud-function.service';
import { TierCatalogService } from 'src/app/services/subscriptions/tier-catalog.service';
import { StripeService } from 'ngx-stripe';

// Launch item M9 (owner decision 2026-11-26): an operator whose plan was
// canceled or is cancelling can restart it from my-account; an account with no
// plan is sent to choose one.
describe('PlanReactivateComponent', () => {
  let fixture: ComponentFixture<PlanReactivateComponent>;
  let component: PlanReactivateComponent;
  let reactivate: jasmine.Spy;
  let handleNextAction: jasmine.Spy;
  let catalog: any;

  const user = (subscriptionMetadata: any) =>
    ({ id: 'u1', email: 'op@rats-e2e.com', subscriptionMetadata }) as any;
  const canceled = { status: 'canceled', houseType: 'traditional', tier: 'starter' };

  const setup = (u: any, opts: { catalogDown?: boolean } = {}) => {
    reactivate = jasmine.createSpy('reactivateOperatorSubscription');
    handleNextAction = jasmine.createSpy('handleNextAction');
    catalog = opts.catalogDown ? null : {
      currency: 'usd',
      tiers: [
        {
          houseType: 'traditional',
          tier: 'starter',
          name: 'Starter',
          prices: { month: { amountCents: 6900 }, year: null },
        },
      ],
    };
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      declarations: [PlanReactivateComponent],
      providers: [
        { provide: CloudFunctionService, useValue: { reactivateOperatorSubscription: reactivate } },
        { provide: StripeService, useValue: { getInstance: () => ({ handleNextAction }) } },
        {
          provide: TierCatalogService,
          useValue: { getCatalog: () => (catalog ? of(catalog) : throwError('down')) },
        },
      ],
    });
    fixture = TestBed.createComponent(PlanReactivateComponent);
    component = fixture.componentInstance;
    component.user = u;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  const byTestId = (el: HTMLElement, id: string) =>
    el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

  it('offers nothing for an active plan', () => {
    const el = setup(user({ status: 'active', tier: 'starter' }));
    expect(byTestId(el, 'reactivate-plan')).toBeNull();
    expect(byTestId(el, 'choose-plan')).toBeNull();
  });

  it('offers Reactivate for a canceled plan, and confirms the price before charging', () => {
    const el = setup(user(canceled));
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    expect(reactivate).not.toHaveBeenCalled();
    expect(byTestId(el, 'reactivate-confirm-text')!.textContent).toContain('$69.00');
    expect(byTestId(el, 'reactivate-confirm-text')!.textContent).toContain('today');
  });

  it('reactivates on confirm, once, and reports the new plan', fakeAsync(() => {
    const el = setup(user(canceled));
    let emitted: any = null;
    component.reactivated.subscribe((u: any) => (emitted = u));
    reactivate.and.returnValue(
      Promise.resolve({ id: 'u1', subscriptionMetadata: { ...canceled, status: 'active' } }),
    );
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    const confirm = byTestId(el, 'reactivate-confirm')!;
    confirm.click();
    confirm.click();
    tick();
    fixture.detectChanges();
    expect(reactivate).toHaveBeenCalledTimes(1);
    expect(reactivate.calls.mostRecent().args[0].id).toBe('u1');
    expect(emitted.subscriptionMetadata.status).toBe('active');
    expect(byTestId(el, 'reactivate-notice')!.textContent).toContain('active again');
  }));

  it('offers Reactivate for an incomplete_expired plan (a restart never paid), charging today', () => {
    const el = setup(user({ ...canceled, status: 'incomplete_expired' }));
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    expect(byTestId(el, 'reactivate-confirm-text')!.textContent).toContain('today');
    expect(byTestId(el, 'reactivate-confirm-text')!.textContent).toContain('no new free trial');
  });

  it('resumes a cancelling plan without a charge-today warning', () => {
    const el = setup(user({ ...canceled, status: 'cancelling' }));
    expect(byTestId(el, 'reactivate-plan')!.textContent).toContain('Resume');
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    expect(byTestId(el, 'reactivate-confirm-text')!.textContent).not.toContain('today');
  });

  it('says payment needs attention when Stripe leaves the new plan incomplete', fakeAsync(() => {
    const el = setup(user(canceled));
    reactivate.and.returnValue(
      Promise.resolve({ id: 'u1', subscriptionMetadata: { ...canceled, status: 'incomplete' } }),
    );
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    byTestId(el, 'reactivate-confirm')!.click();
    tick();
    fixture.detectChanges();
    expect(byTestId(el, 'reactivate-notice')!.textContent).toContain('Manage Billing');
  }));

  // S4: the bank asks the operator to confirm the restarted plan's first payment.
  const restartNeedingConfirmation = (el: HTMLElement) => {
    reactivate.and.returnValue(
      Promise.resolve({
        id: 'u1',
        subscriptionMetadata: { ...canceled, status: 'incomplete' },
        paymentAction: { clientSecret: 'pi_1_secret_x' },
      }),
    );
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    byTestId(el, 'reactivate-confirm')!.click();
    tick();
    fixture.detectChanges();
  };

  it("shows the bank's 3-D Secure step for the payment, and says when it is confirmed", fakeAsync(() => {
    const el = setup(user(canceled));
    let emitted: any = null;
    component.reactivated.subscribe((u: any) => (emitted = u));
    handleNextAction.and.resolveTo({ paymentIntent: { status: 'succeeded' } });

    restartNeedingConfirmation(el);

    expect(handleNextAction).toHaveBeenCalledWith({ clientSecret: 'pi_1_secret_x' });
    expect(reactivate).toHaveBeenCalledTimes(1);
    expect(byTestId(el, 'reactivate-notice')!.textContent).toContain('Payment confirmed');
    // The step is the browser's: it isn't handed on with the user.
    expect(emitted.paymentAction).toBeUndefined();
  }));

  it('points to Manage Billing when the bank step fails', fakeAsync(() => {
    const el = setup(user(canceled));
    handleNextAction.and.resolveTo({ error: { message: 'We are unable to authenticate.' } });

    restartNeedingConfirmation(el);

    const notice = byTestId(el, 'reactivate-notice')!.textContent!;
    expect(notice).toContain('unable to authenticate');
    expect(notice).toContain('Manage Billing');
  }));

  it("S4 review: when Stripe.js can't show the step, gives the 23-hour deadline and no 'reload the page'", fakeAsync(() => {
    const el = setup(user(canceled));
    TestBed.inject(StripeService).getInstance = () => undefined as any;

    restartNeedingConfirmation(el);

    const notice = byTestId(el, 'reactivate-notice')!.textContent!;
    expect(notice).toContain('within 23 hours');
    expect(notice).toContain('Manage Billing');
    expect(notice).not.toContain('reload');
  }));

  it('gives the 23-hour deadline when the payment needs attention with no step', fakeAsync(() => {
    const el = setup(user(canceled));
    reactivate.and.returnValue(
      Promise.resolve({ id: 'u1', subscriptionMetadata: { ...canceled, status: 'incomplete' } }),
    );
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    byTestId(el, 'reactivate-confirm')!.click();
    tick();
    fixture.detectChanges();
    expect(byTestId(el, 'reactivate-notice')!.textContent).toContain('within 23 hours');
  }));

  it('shows the server message and a way to choose a plan when it refuses', fakeAsync(() => {
    const el = setup(user(canceled));
    reactivate.and.returnValue(
      Promise.reject({
        code: 'functions/failed-precondition',
        message: 'This plan is no longer offered. Choose a plan to subscribe again.',
      }),
    );
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    byTestId(el, 'reactivate-confirm')!.click();
    tick();
    fixture.detectChanges();
    expect(byTestId(el, 'reactivate-error')!.textContent).toContain('no longer offered');
    expect(byTestId(el, 'choose-plan')!.getAttribute('href')).toContain('/pricing');
  }));

  it('sends an account that never had a plan to choose one, keeping from=app', () => {
    const el = setup(user({ status: '' }));
    component.fromApp = true;
    fixture.detectChanges();
    expect(byTestId(el, 'reactivate-plan')).toBeNull();
    expect(byTestId(el, 'choose-plan')!.getAttribute('href')).toBe('/pricing?from=app');
  });

  it('confirms without a price when the catalog is unavailable', () => {
    const el = setup(user(canceled), { catalogDown: true });
    byTestId(el, 'reactivate-plan')!.click();
    fixture.detectChanges();
    const text = byTestId(el, 'reactivate-confirm-text')!.textContent!;
    expect(text).not.toMatch(/\$\d/);
    expect(text).toContain('today');
  });
});
