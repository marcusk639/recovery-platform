import { Component, EventEmitter, Input, OnInit, Output } from '@angular/core';
import { User } from 'src/app/entities/User';
import { CloudFunctionService } from 'src/app/services/functions/cloud-function.service';
import { TierCatalogService } from 'src/app/services/subscriptions/tier-catalog.service';
import { StripeService } from 'ngx-stripe';
import {
  NOT_CONFIRMED_MESSAGE,
  stripeCardAuthenticator,
  UNAVAILABLE_MESSAGE,
} from 'src/app/services/stripe/card-authentication';

type StoredPlan = { status?: string; tier?: string; houseType?: string };

// Must match REACTIVATABLE_STATUSES in regroup/functions/src/util/checkoutGuard.ts,
// plus 'cancelling' (resumed in place).
const RESTARTABLE = ['canceled', 'incomplete_expired', 'cancelling'];
const LIVE = ['active', 'trialing'];
// Stripe gives an incomplete subscription 23 hours to be paid, then ends it
// (incomplete_expired) and voids its invoice.
const FINISH_IN_BILLING =
  'Complete it in Manage Billing within 23 hours, or the restart lapses and nothing is charged.';
const NEEDS_ATTENTION = `Your plan was restarted, but its first payment needs attention. ${FINISH_IN_BILLING}`;
// Our own messages are written for checkout ("reload the page", "use a
// different card"), which would contradict Manage Billing here.
const OWN_MESSAGES = [NOT_CONFIRMED_MESSAGE, UNAVAILABLE_MESSAGE];

/**
 * my-account's way back to a plan (launch item M9, owner decision 2026-11-26).
 * - canceled, or incomplete_expired (a restart whose first payment was never
 *   made): "Reactivate" creates a new subscription on the stored plan via
 *   reactivateOperatorSubscription. There is no trial, so the saved card is
 *   charged today; the confirm step says so, with the monthly price when the
 *   catalog has it.
 * - cancelling: "Resume" undoes the pending cancellation; no new charge.
 * - no plan at all (or the server refuses): "Choose a plan" opens /pricing.
 * - a restart whose payment the bank wants confirmed (3-D Secure): the
 *   server returns `paymentAction.clientSecret` with the plan recorded as
 *   `incomplete`; Stripe.js shows the bank's step here, and once it succeeds
 *   the subscription webhooks record the plan active.
 * The server re-checks everything (tier billing, sales switch, status), so
 * this component only decides what to offer.
 */
@Component({
  selector: 'app-plan-reactivate',
  templateUrl: './plan-reactivate.component.html',
})
export class PlanReactivateComponent implements OnInit {
  @Input() user: User;
  @Input() fromApp = false;
  @Output() reactivated = new EventEmitter<User>();

  confirming = false;
  pending = false;
  notice = '';
  error = '';
  showChoosePlan = false;
  private monthlyCents: number | null = null;

  constructor(
    private functions: CloudFunctionService,
    private tierCatalog: TierCatalogService,
    private stripeService: StripeService,
  ) {}

  ngOnInit(): void {
    const meta = this.meta;
    if (!meta?.tier || !this.canRestart) return;
    this.tierCatalog.getCatalog().subscribe({
      next: (catalog) => {
        const entry = catalog.tiers.find(
          (t) => t.houseType === meta.houseType && t.tier === meta.tier,
        );
        this.monthlyCents = entry?.prices.month?.amountCents ?? null;
      },
      error: () => (this.monthlyCents = null),
    });
  }

  private get meta(): StoredPlan | undefined {
    // The stored record carries tier and houseType, which the web entity omits.
    return this.user?.subscriptionMetadata as StoredPlan | undefined;
  }

  get status(): string {
    return this.meta?.status || '';
  }

  get canRestart(): boolean {
    return RESTARTABLE.includes(this.status);
  }

  get hasNoPlan(): boolean {
    return !this.status;
  }

  get isResume(): boolean {
    return this.status === 'cancelling';
  }

  get choosePlanHref(): string {
    return this.fromApp ? '/pricing?from=app' : '/pricing';
  }

  get confirmText(): string {
    if (this.isResume) {
      return 'Resume your plan? Your cancellation is undone and billing continues as before.';
    }
    const price =
      this.monthlyCents !== null
        ? ` at $${(this.monthlyCents / 100).toFixed(2)}/month`
        : ' at its current price';
    return `Reactivate your plan${price}? Your saved card is charged today; there is no new free trial.`;
  }

  start(): void {
    this.error = '';
    this.notice = '';
    this.confirming = true;
  }

  cancel(): void {
    this.confirming = false;
  }

  /** The bank's 3-D Secure step for the restarted plan's first payment. */
  private async confirmPayment(clientSecret: string): Promise<string> {
    try {
      await stripeCardAuthenticator(this.stripeService)(clientSecret);
      return 'Payment confirmed. Your plan is active again.';
    } catch (err) {
      // Stripe's own message (the bank refused) says why; ours never apply here.
      const stripeMessage: string = (err && (err as { message?: string }).message) || '';
      const reason = OWN_MESSAGES.includes(stripeMessage) ? '' : ` ${stripeMessage}`;
      // The step may never have opened (Stripe.js unavailable), so don't blame the bank.
      return `Your plan was restarted, but its first payment wasn't confirmed.${reason} ${FINISH_IN_BILLING}`;
    }
  }

  async confirm(): Promise<void> {
    if (this.pending) return;
    this.pending = true;
    this.error = '';
    try {
      const { paymentAction, ...updated } = (await this.functions.reactivateOperatorSubscription(
        this.user,
      )) as User & { paymentAction?: { clientSecret?: string } };
      const status = updated.subscriptionMetadata?.status;
      this.confirming = false;
      if (LIVE.includes(status)) {
        this.notice = 'Your plan is active again.';
      } else if (paymentAction?.clientSecret) {
        this.notice = await this.confirmPayment(paymentAction.clientSecret);
      } else {
        this.notice = NEEDS_ATTENTION;
      }
      this.reactivated.emit(updated as User);
    } catch (err) {
      // HttpsError messages from the callable are written for operators.
      this.error =
        (err as { message?: string } | null)?.message ||
        'Your plan could not be restarted. Please try again.';
      this.showChoosePlan = true;
      this.confirming = false;
    } finally {
      this.pending = false;
    }
  }
}
