import { Component, OnInit, ViewChild, Input, Output, EventEmitter } from '@angular/core';
import { FormGroup, FormBuilder, Validators } from '@angular/forms';
import {
  StripeService,
  Elements,
  Element as StripeElement,
  ElementsOptions,
  StripeCardComponent,
  ElementOptions,
} from 'ngx-stripe';
import { User } from 'src/app/entities/User';
import { AuthService } from 'src/app/services/auth/auth-service.service';
import { PaymentMethod } from 'ngx-stripe/lib/interfaces/payment-intent';
import { ModalService } from 'src/app/services/modal.service';
import { AngularFireAnalytics } from '@angular/fire/analytics';
import { BillingInterval, HouseType } from 'src/app/entities/TierCatalog';
import { stripeCardAuthenticator } from 'src/app/services/stripe/card-authentication';
import { isAccountKept } from 'src/app/services/auth/checkout-outcome';

/** A kept signup whose session is gone can't retry here: it signs in first. */
export const ACCOUNT_KEPT_SIGN_IN_MESSAGE =
  'Your account was created. Sign in to finish choosing a plan.';

@Component({
  selector: 'billing-info',
  templateUrl: './billing-info.component.html',
  styleUrls: ['./billing-info.component.css'],
})
export class BillingInfoComponent implements OnInit {
  @Input() formGroup: FormGroup;
  @Input() user: User;
  @Input() setBillingCompleted: (value: boolean) => any;
  @Input() setSubmitPaymentInfo?: (submitFn: () => any) => any;
  @Output() onSubmit?: EventEmitter<any> = new EventEmitter();
  @Input() setLoading: (value: boolean) => any;
  @Input() loading: boolean = false;
  @Input() showSubmit?: boolean = true;
  @Input() initialSubscription: boolean = false;
  @Input() houseType: HouseType;
  @Input() tier: string;
  @Input() billingInterval: BillingInterval = 'month';
  // Signed in on /signup (launch item M9): check out this account instead of
  // creating one. A failure never deletes it (AuthService.subscribeExistingOperator).
  @Input() existingAccount = false;
  @Input() fromApp = false;
  // Set when the server refuses because the account has a plan, or had one:
  // the page links to my-account, where Reactivate and Manage Billing live.
  accountRefusal: 'plan-exists' | 'plan-ended' | null = null;
  // A kept signup with no session: show the sign-in link.
  signInToFinish = false;

  elements: Elements;
  cardNumber: StripeElement;
  cardExpiration: StripeElement;
  cardCvc: StripeElement;

  // optional parameters
  elementsOptions: ElementsOptions = {
    locale: 'en',
  };

  elementStyles: ElementOptions = {
    //@ts-ignore
    classes: {
      base: 'StripeElement',
      focus: 'StripeElement',
      empty: 'StripeElement',
    },
    style: {
      base: {
        color: '#495057',
        // lineHeight: '30px',
        fontFamily: 'system-ui',
        fontSize: '14px',
        fontStyle: 'black',
        '::placeholder': {
          color: 'rgba(68, 68, 68, 0.6)',
        },
      },
    },
  };

  stripeTest: FormGroup;

  constructor(
    private fb: FormBuilder,
    private stripeService: StripeService,
    private authService: AuthService,
    private modalService: ModalService,
    private analytics: AngularFireAnalytics,
  ) {}

  getElementStyles(type?: 'Expiration' | 'Cvc') {
    const prefix = type || 'Stripe';
    const className = `StripeElement ${prefix}Element`;
    return {
      classes: {
        base: className,
        focus: className,
        empty: className,
      },
      style: {
        base: {
          color: '#495057',
          // lineHeight: '50px',
          fontFamily: 'system-ui',
          fontSize: '14px',
          fontStyle: 'black',
          '::placeholder': {
            color: 'rgba(68, 68, 68, 0.6)',
          },
        },
      },
    };
  }

  displayErrors(id: string, event: any) {
    const displayError = document.getElementById(id);
    if (event.error) {
      displayError.textContent = event.error.message;
      this.modalService.disableConfirm = true;
    } else {
      displayError.textContent = '';
      this.modalService.disableConfirm = false;
    }
  }

  setSubmitFn() {
    this.modalService.onConfirm = this.buy.bind(this);
  }

  ngOnInit() {
    this.stripeTest = this.fb.group({
      name: ['', [Validators.required]],
    });
    this.stripeService.elements(this.elementsOptions).subscribe((elements) => {
      this.elements = elements;
      // Only mount the element the first time
      if (!this.cardNumber) {
        this.cardNumber = this.elements.create('cardNumber', this.getElementStyles());
        this.cardNumber.on('change', (event) => this.displayErrors('card-errors', event));
      }
      if (!this.cardExpiration) {
        this.cardExpiration = this.elements.create(
          'cardExpiry',
          this.getElementStyles('Expiration'),
        );
        this.cardExpiration.on('change', (event) => this.displayErrors('exp-errors', event));
      }
      if (!this.cardCvc) {
        this.cardCvc = this.elements.create('cardCvc', {
          ...this.getElementStyles('Cvc'),
          placeholder: 'CVV',
        });
        this.cardCvc.on('change', (event) => this.displayErrors('cvc-errors', event));
      }
      this.cardNumber.mount('#card-number');
      this.cardExpiration.mount('#card-expiration');
      this.cardCvc.mount('#card-cvc');
    });
    this.setSubmitFn();
  }

  get accountQueryParams() {
    return this.fromApp ? { from: 'app' } : {};
  }

  /**
   * /login, then back to /signup with this plan (util/signup-return.ts). The
   * same object until an input changes: RouterLink rebuilds its URL for a new one.
   */
  get signInQueryParams(): { [key: string]: string } {
    const key = [this.houseType, this.tier, this.billingInterval, this.fromApp].join('|');
    if (key !== this.signInParamsKey) {
      this.signInParamsKey = key;
      this.signInParams = {
        next: 'signup',
        ...(this.houseType ? { houseType: this.houseType } : {}),
        ...(this.tier ? { tier: this.tier } : {}),
        period: this.billingInterval,
        ...this.accountQueryParams,
      };
    }
    return this.signInParams;
  }
  private signInParamsKey: string | null = null;
  private signInParams: { [key: string]: string } = {};

  buy() {
    const name = this.stripeTest.get('name').value;
    this.accountRefusal = null;
    this.signInToFinish = false;
    this.setLoading(true);
    return (
      this.stripeService.stripe
        //@ts-ignore
        .createPaymentMethod('card', this.cardNumber, {
          billing_details: { name },
        })
        .toPromise()
        .then(async (result) => {
          if (result.paymentMethod) {
            // should be if this.onsubmit && !initialSubscription
            if (this.onSubmit && !this.initialSubscription) {
              this.onSubmit.emit({
                user: this.user,
                paymentMethod: result.paymentMethod,
              });
            } else {
              const subscribe = this.existingAccount
                ? this.authService.subscribeExistingOperator
                : this.authService.subscribeOperator;
              await subscribe.call(
                this.authService,
                this.user,
                result.paymentMethod.id,
                this.houseType,
                this.tier,
                this.billingInterval,
                // A card whose bank asks for 3-D Secure: Stripe.js shows the step.
                stripeCardAuthenticator(this.stripeService),
              );
              this.analytics.logEvent('subscription-created');
              this.setBillingCompleted(true);
              this.setLoading(false);
              this.authService.clearCachedDetails();
            }
          } else if (result.error) {
            this.setLoading(false);
            this.displayErrors('card-errors', { error: result.error });
          }
        })
        .catch(async (error) => {
          // Surface the callable's message when available (e.g. a declined
          // card or a subscription validation error) rather than a generic
          // message that hides why checkout failed.
          let message = (error && (error as any).message) || 'Payment failed. Please try again.';
          if (isAccountKept(error)) {
            // A new signup whose 3-D Secure round trip failed, or whose checkout
            // failed ambiguously, keeps its account (signed in, no recorded
            // plan): the retry checks out that account.
            const account = await this.authService.signedInAccount().catch((): null => null);
            if (account) {
              this.user = account;
              this.existingAccount = true;
            } else {
              // Signed out meanwhile: a retry here would create the account
              // again and be told the email is in use.
              console.error('Signup kept its account, but its session is gone', error.code);
              this.signInToFinish = true;
              message = `${message} ${ACCOUNT_KEPT_SIGN_IN_MESSAGE}`;
            }
          }
          this.setLoading(false);
          this.displayErrors('card-errors', { error: { message } });
          const reason = error && (error as any).details && (error as any).details.reason;
          this.accountRefusal = reason === 'plan-exists' || reason === 'plan-ended' ? reason : null;
          this.authService.clearCachedDetails();
        })
    );
  }
}
