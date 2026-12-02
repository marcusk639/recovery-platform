/**
 * refundPaybackRetry: pays houses back for failed refunds whose payback is
 * still owed (owner decision 2026-12-02, "Split them"; webhooks/refundFailure.ts
 * records the payback as owed and tries once). Hourly, each owed payback is
 * tried again with its fixed idempotency key until the transfer exists
 * (webhooks/refundPaybackPay.ts, which looks for an existing transfer first).
 * A definite refusal moves the next try to a new key (Stripe caches a refused
 * request under its key); an ambiguous answer is retried under the same one.
 *
 * Logs ids, amounts and Stripe error codes only. A payback owed for more than
 * OVERDUE_DAYS is logged at error once (`refund_payback.overdue`), for an
 * alert: the platform's balance needs topping up or the house's account looked
 * at. One that fails for a non-Stripe reason fails the run after the rest.
 */
import * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { onSchedule } from '../util/sentry/scheduler';
import { STRIPE_SECRET_KEY } from '../config';
import { createStripeClient } from '../util/stripe';
import { attemptPayback } from '../webhooks/refundPaybackPay';
import { markPaybackOverdueLogged, paybacksStillOwed } from '../webhooks/refundPaybackOwed';

export const OVERDUE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface PaybackRetryResult {
  owed: number;
  paid: number;
  stillOwed: number;
  failed: number;
}

export async function retryOwedPaybacks(
  stripe: Stripe,
  db: admin.firestore.Firestore,
  nowMs: number = Date.now(),
): Promise<PaybackRetryResult> {
  const owed = await paybacksStillOwed(db);
  const result: PaybackRetryResult = { owed: owed.length, paid: 0, stillOwed: 0, failed: 0 };
  for (const record of owed) {
    const ids = { refundId: record.refundId, chargeId: record.chargeId };
    let cents = 0;
    try {
      const state = await attemptPayback(stripe, db, record, nowMs);
      if (state.paid) {
        result.paid += 1;
        continue;
      }
      cents = state.cents;
      result.stillOwed += 1;
    } catch {
      result.failed += 1;
      logger.error('refund_payback.retry_failed', ids);
    }
    // Still owed, for whatever reason: past OVERDUE_DAYS, tell an alert once.
    if (!record.overdueLogged && nowMs - record.owedSinceMs > OVERDUE_DAYS * DAY_MS) {
      logger.error('refund_payback.overdue', {
        ...ids,
        amount: cents || record.amountCents,
        owedDays: Math.floor((nowMs - record.owedSinceMs) / DAY_MS),
      });
      await markPaybackOverdueLogged(db, record.refundId).catch(() => undefined);
    }
  }
  return result;
}

export const refundPaybackRetry = onSchedule(
  { schedule: '25 * * * *', timeZone: 'UTC', timeoutSeconds: 300, secrets: [STRIPE_SECRET_KEY] },
  async () => {
    const result = await retryOwedPaybacks(createStripeClient(), admin.firestore());
    logger.info('refund_payback.retried', { ...result });
    // Every other payback was still tried; failing the run makes it visible.
    if (result.failed > 0) throw new Error('refund_payback.retry_failed');
  },
);
