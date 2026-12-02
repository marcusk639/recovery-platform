import { logger } from 'firebase-functions';
import { sendEmail, regroupEmail } from './email';
import { escapeHtml } from './escapeHtml';

/**
 * The welcome email createOperatorSubscription sends a new operator once their
 * first checkout has succeeded: the plan, when the free trial ends, where to
 * get the app, and which email to sign in with.
 *
 * Best effort: welcomeNewOperator never throws and gives up waiting after
 * WELCOME_SEND_TIMEOUT_MS, so the email can never fail, reverse or time out a
 * checkout that already succeeded. It logs the uid only, never the address.
 */

// The same links as mobile/src/config/storeLinks.ts and the web's
// app-link-landing component (a drift test keeps the three equal).
export const APP_STORE_URL = 'https://apps.apple.com/us/app/regroup-sober-living-app/id1502040260';
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.regroup.app';

/** How long the checkout waits on the welcome send before returning anyway. */
export const WELCOME_SEND_TIMEOUT_MS = 10_000;

// No house exists yet, so there is no house time zone. Los Angeles gives the
// earliest date any US mainland operator sees for the trial end, so the email
// never names a day later than the operator's own calendar does.
const TRIAL_DATE_ZONE = 'America/Los_Angeles';

export interface OperatorWelcomeContent {
  planLabel: string;
  billingInterval: 'month' | 'year';
  /** Stripe's trial_end in ms, or null when the plan is not trialing. */
  trialEndsAt: number | null;
  signInEmail: string;
}

export interface OperatorWelcomeEmail {
  subject: string;
  text: string;
  html: string;
}

const formatTrialEnd = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: TRIAL_DATE_ZONE,
  });

/** The welcome's subject and bodies. The html body escapes every interpolated value. */
export function buildOperatorWelcomeEmail(content: OperatorWelcomeContent): OperatorWelcomeEmail {
  const billed = content.billingInterval === 'year' ? 'billed yearly' : 'billed monthly';
  const planLine = `Your ${content.planLabel} plan (${billed}) is set up.`;
  const trialLine =
    content.trialEndsAt === null
      ? null
      : `Your free trial ends on ${formatTrialEnd(content.trialEndsAt)}.`;
  const signInLine = `Next, get the Regroup app and sign in with this email (${content.signInEmail}) to set up your houses.`;

  const text = [
    'Welcome to Regroup!',
    '',
    planLine,
    ...(trialLine ? [trialLine] : []),
    '',
    signInLine,
    `App Store: ${APP_STORE_URL}`,
    `Google Play: ${PLAY_STORE_URL}`,
    '',
    `Questions? Reply to this email or write to ${regroupEmail}.`,
  ].join('\n');

  const p = (s: string) =>
    `<p style="font-size: 16px; line-height: 1.5; color: #555;">${escapeHtml(s)}</p>`;
  const link = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" style="color: #007bff;">${escapeHtml(label)}</a>`;
  const html = [
    '<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">',
    '<h2 style="color: #333; text-align: center;">Welcome to Regroup</h2>',
    p(planLine),
    trialLine ? p(trialLine) : '',
    p(signInLine),
    '<p style="font-size: 16px; line-height: 1.8;">',
    link(APP_STORE_URL, `App Store: ${APP_STORE_URL}`),
    '<br>',
    link(PLAY_STORE_URL, `Google Play: ${PLAY_STORE_URL}`),
    '</p>',
    '<hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">',
    '<p style="font-size: 12px; color: #999; text-align: center;">',
    escapeHtml(`Questions? Reply to this email or write to ${regroupEmail}.`),
    '</p>',
    '</div>',
  ].join('');

  return { subject: 'Welcome to Regroup', text, html };
}

const nonEmpty = (v: unknown): boolean => typeof v === 'string' && v !== '';

/**
 * Whether the stored record before this checkout (CheckoutClaim.before) shows
 * no earlier plan. Checkout also admits returning operators (a canceled or
 * incomplete_expired plan that is tier-less or on a retired tier): any earlier
 * subscription id or status means they were welcomed, or subscribed, before.
 * Unknown (no record of what was there) is not a first plan.
 */
export function isFirstOperatorPlan(
  before: { subscriptionMetadata: Record<string, unknown> | null } | undefined,
): boolean {
  if (!before) return false;
  const meta = before.subscriptionMetadata;
  if (!meta) return true;
  return !nonEmpty(meta.subscriptionId) && !nonEmpty(meta.status);
}

export interface WelcomeCheckout {
  uid: string;
  /**
   * The callable's request.auth, passed whole: the sign-in email
   * (auth.token.email, never the payload's) is read inside the try below, so
   * a missing token can't throw at the call site.
   */
  auth: { token?: { email?: unknown } } | undefined;
  before: { subscriptionMetadata: Record<string, unknown> | null } | undefined;
  planLabel: string;
  billingInterval: 'month' | 'year';
  /** The written subscription's status and currentPeriodEnd (trial_end while trialing). */
  status: unknown;
  currentPeriodEnd: unknown;
}

const trialEndOf = (status: unknown, periodEnd: unknown): number | null =>
  status === 'trialing' &&
  typeof periodEnd === 'number' &&
  Number.isFinite(periodEnd) &&
  periodEnd > 0
    ? periodEnd
    : null;

async function sendWithin(send: Promise<boolean>, timeoutMs: number): Promise<boolean | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  try {
    return await Promise.race([send, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Sends the welcome for a successful first checkout. Never throws. */
export async function welcomeNewOperator(
  checkout: WelcomeCheckout,
  timeoutMs: number = WELCOME_SEND_TIMEOUT_MS,
): Promise<void> {
  const userId = checkout.uid;
  try {
    if (!isFirstOperatorPlan(checkout.before)) {
      logger.info('operator_welcome.skipped', { userId, reason: 'returning-operator' });
      return;
    }
    const signInEmail = checkout.auth?.token?.email;
    if (typeof signInEmail !== 'string' || signInEmail === '') {
      logger.warn('operator_welcome.skipped', { userId, reason: 'no-sign-in-email' });
      return;
    }
    const email = buildOperatorWelcomeEmail({
      planLabel: checkout.planLabel,
      billingInterval: checkout.billingInterval,
      trialEndsAt: trialEndOf(checkout.status, checkout.currentPeriodEnd),
      signInEmail,
    });
    const outcome = await sendWithin(
      sendEmail({ ...email, to: signInEmail, from: regroupEmail }),
      timeoutMs,
    );
    if (outcome === 'timeout') logger.error('operator_welcome.timed_out', { userId, timeoutMs });
    else if (outcome) logger.info('operator_welcome.sent', { userId });
    // sendEmail has already logged SendGrid's reason, without the address.
    else logger.error('operator_welcome.send_failed', { userId });
  } catch (error) {
    // Name only: an error's message can echo the recipient address.
    logger.error('operator_welcome.failed', {
      userId,
      name: error instanceof Error ? error.name : typeof error,
    });
  }
}
