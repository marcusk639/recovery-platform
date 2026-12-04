/**
 * Creates the Stripe refund for one app request, exactly once.
 *
 * The idempotency key covers a retry within Stripe's 24 hours. A retry after
 * that (a request whose record is still pending because the first attempt
 * crashed after Stripe answered) would make a second refund, so the charge's
 * refunds are first searched for one carrying this request's id.
 *
 * Deliberately no `reverse_transfer` and no `refund_application_fee`: the
 * charge.refunded webhook reverses the house's share by the one policy that
 * also covers Dashboard refunds (houseShare.ts). `reverse_transfer` would pull
 * the whole refund from the house and leave the platform its margin.
 */
import type Stripe from 'stripe';
import { HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import { isStripeRefusal } from '../util/stripe';
import type { RefundRequest } from './refundRecord';

/** The reasons the app offers. Stripe has its own for two of them. */
export const REFUND_REASONS = ['requested_by_customer', 'duplicate', 'other'] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];

const STRIPE_REASON: Partial<Record<RefundReason, Stripe.RefundCreateParams.Reason>> = {
  requested_by_customer: 'requested_by_customer',
  duplicate: 'duplicate',
};

export const refundIdempotencyKey = (req: RefundRequest) =>
  `rent-refund-${req.paymentId}-${req.requestId}`;

/** The refund an earlier attempt of this request made, if Stripe has one. */
export async function findRequestRefund(
  stripe: Stripe,
  chargeId: string,
  requestId: string,
): Promise<Stripe.Refund | null> {
  const refunds = (await stripe.refunds.list({ charge: chargeId, limit: 100 })).data;
  return refunds.find((r) => r.metadata?.refundRequestId === requestId) ?? null;
}

/** Ids a Stripe failure is logged with. */
export interface StripeCallIds {
  paymentId: string;
  houseId: string;
}

/** Stripe's answer as a client error, never Stripe's own message; ids and codes logged. */
function refundError(err: unknown, req: StripeCallIds): HttpsError {
  const e = err as { type?: string; code?: string; statusCode?: number; requestId?: string };
  logger.error('refundRentPayment: Stripe refused or failed', {
    paymentId: req.paymentId,
    houseId: req.houseId,
    type: e?.type ?? null,
    code: e?.code ?? null,
    statusCode: e?.statusCode ?? null,
    stripeRequestId: e?.requestId ?? null,
  });
  if (isStripeRefusal(err)) {
    return new HttpsError(
      'failed-precondition',
      "Stripe didn't accept this refund. Check the amount, or contact Regroup support.",
    );
  }
  return new HttpsError(
    'unavailable',
    "Couldn't reach Stripe. Tap Refund again: the same refund is never made twice.",
  );
}

/**
 * Runs Stripe calls so that any failure reaches the client in our words and
 * the logs with codes only (Stripe's messages can carry customer details).
 */
export async function withStripe<T>(ids: StripeCallIds, call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (err) {
    if (err instanceof HttpsError) throw err;
    throw refundError(err, ids);
  }
}

export async function createRefundOnce(
  stripe: Stripe,
  chargeId: string,
  req: RefundRequest,
): Promise<Stripe.Refund> {
  return withStripe(req, async () => {
    const existing = await findRequestRefund(stripe, chargeId, req.requestId);
    if (existing) return existing;
    const stripeReason = STRIPE_REASON[req.reason as RefundReason];
    return stripe.refunds.create(
      {
        charge: chargeId,
        amount: req.amountCents,
        ...(stripeReason ? { reason: stripeReason } : {}),
        metadata: {
          houseId: req.houseId,
          initiatedByUid: req.initiatedByUid,
          reason: req.reason,
          paymentId: req.paymentId,
          refundRequestId: req.requestId,
        },
      },
      { idempotencyKey: refundIdempotencyKey(req) },
    );
  });
}
