import { Component, OnInit } from '@angular/core';
import { BaseComponent } from '../base.component';
import { SubscriptionService } from 'src/app/services/subscriptions/subscription.service';
import { CloudFunctionService } from 'src/app/services/functions/cloud-function.service';
import { FormGroup } from '@angular/forms';

export const SUBSCRIBED_MESSAGE = "You're subscribed.";
export const INVALID_EMAIL_MESSAGE = 'Please enter a valid email address.';
export const RATE_LIMITED_MESSAGE = 'Too many sign-ups right now. Please try again in a few minutes.';
export const SUBSCRIBE_FAILED_MESSAGE = "We couldn't subscribe you. Please try again.";

/** The message for a failed subscribeToNewsletter call (firebase 8 codes are bare). */
const failureMessage = (error: unknown): string => {
  const code = (error as { code?: unknown } | null)?.code;
  const bare = typeof code === 'string' ? code.replace(/^functions\//, '') : '';
  if (bare === 'invalid-argument') return INVALID_EMAIL_MESSAGE;
  if (bare === 'resource-exhausted') return RATE_LIMITED_MESSAGE;
  return SUBSCRIBE_FAILED_MESSAGE;
};

/**
 * Newsletter signup on / and /subscribe (OD-11). Calls the subscribeToNewsletter
 * callable; success is shown only when it answers `{ ok: true }`.
 */
@Component({
  selector: 'app-subscribe',
  templateUrl: './subscribe.component.html',
  styleUrls: ['./subscribe.component.css']
})
export class SubscribeComponent extends BaseComponent implements OnInit {
  formGroup: FormGroup;
  showMessage: boolean = false;
  submitting = false;
  error = '';
  readonly subscribedMessage = SUBSCRIBED_MESSAGE;

  constructor(
    private subscriptionService: SubscriptionService,
    private functions: CloudFunctionService,
  ) {
    super();
  }

  get valid() {
    return this.formGroup && this.formGroup.valid;
  }

  ngOnInit(): void {
    this.formGroup = this.subscriptionService.buildForm();
    this.formGroup.valueChanges.subscribe(() => {
      this.showMessage = false;
      this.error = '';
    });
  }

  async submit() {
    if (!this.formGroup || this.submitting) return;
    this.submitting = true;
    this.showMessage = false;
    this.error = '';
    try {
      const result = await this.functions.subscribeToNewsletter(this.formGroup.get('email').value);
      if (result && result.ok === true) {
        this.showMessage = true;
      } else {
        this.error = SUBSCRIBE_FAILED_MESSAGE;
      }
    } catch (error) {
      // The code only: the error carries no email, but log nothing personal.
      console.error('Newsletter signup failed', (error as { code?: unknown } | null)?.code);
      this.error = failureMessage(error);
    } finally {
      this.submitting = false;
    }
  }
}
