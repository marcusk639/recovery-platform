/**
 * refundRentPayment's steps once the caller is known to be the house's money
 * staff: preview what a refund would cost the house, or make it once.
 *
 * Order matters for idempotency: a request whose refund is already recorded
 * answers from the record before anything else (the payment may be fully
 * refunded or disputed by now), and a request left pending by a crash adopts
 * the refund Stripe already made before any check, since that refund lowers
 * what the checks would allow.
 */
import type Stripe from 'stripe';
import * as admin from 'firebase-admin';
import { logger } from 'firebase-functions';
import { houseCostOfRefund, platformMarginOf } from '../webhooks/houseShare';
import { paybackTransfers } from '../webhooks/refundPayback';
import { dueCents, owedPaybacksForCharge } from '../webhooks/refundPaybackOwed';
import { deliverToStaff } from '../util/staffDelivery';
import {
  chargeTarget,
  checkPaymentRecord,
  checkRefundAmount,
  refundTarget,
  type PaymentRecordFields,
  type RefundTarget,
} from './refundChecks';
import {
  refundFailed,
  claimRefundRecord,
  completeRefundRecord,
  readRefundRecord,
  recordOwnerNotice,
  type RecordedRefund,
  type RefundRequest,
} from './refundRecord';
import { createRefundOnce, findRequestRefund, withStripe } from './stripeRefund';
import { ownersToTell, paymentDay, refundNoticeFor, staffNameOf } from './refundNotice';

export interface HouseFields {
  stripeAccountId?: unknown;
  superAdminId?: unknown;
  ownerId?: unknown;
  timezone?: unknown;
}

export interface FlowContext {
  db: admin.firestore.Firestore;
  stripe: Stripe;
  houseId: string;
  house: HouseFields;
  payment: PaymentRecordFields & { createdAt?: unknown };
}

const ids = (ctx: FlowContext, paymentId: string) => ({ paymentId, houseId: ctx.houseId });

const retrieveIntent = (ctx: FlowContext, paymentId: string) =>
  withStripe(ids(ctx, paymentId), () =>
    ctx.stripe.paymentIntents.retrieve(paymentId, { expand: ['latest_charge'] }),
  );

async function loadTarget(
  ctx: FlowContext,
  paymentId: string,
  intent?: Stripe.PaymentIntent,
): Promise<RefundTarget> {
  checkPaymentRecord(paymentId, ctx.payment);
  return refundTarget(
    ctx.houseId,
    ctx.house.stripeAccountId,
    intent ?? (await retrieveIntent(ctx, paymentId)),
  );
}

/**
 * The webhook's reversal for this refund, capped at what is left on the
 * transfer. Read BEFORE the refund is made: afterwards the webhook may
 * already have reversed it, and the cap would shrink the figure to the
 * margin. For a refund an earlier attempt made (`madeRefundId`), its own
 * reversal is added back for the same reason. What the charge's paybacks
 * still hold counts too, and what is still owed on them: after a failed
 * refund's payback, the webhook takes from it what the transfer no longer
 * holds (refundPayback.ts).
 */
async function houseCost(
  ctx: FlowContext,
  paymentId: string,
  target: RefundTarget,
  amountCents: number,
  refundedBefore: number,
  madeRefundId?: string,
): Promise<number> {
  const cost = houseCostOfRefund(amountCents, target.charge, refundedBefore);
  const transferId = target.transferId;
  if (!transferId) return cost;
  return withStripe(ids(ctx, paymentId), async () => {
    const transfer = await ctx.stripe.transfers.retrieve(transferId);
    let reversed = transfer.amount_reversed;
    if (madeRefundId) {
      const own = (await ctx.stripe.transfers.listReversals(transferId, { limit: 100 })).data;
      reversed -= own
        .filter((r) => r.metadata?.refundId === madeRefundId)
        .reduce((sum, r) => sum + r.amount, 0);
    }
    const inPaybacks = (await paybackTransfers(ctx.stripe, target.chargeId)).reduce(
      (sum, t) => sum + Math.max(0, t.amount - t.amount_reversed),
      0,
    );
    const stillOwed = (await owedPaybacksForCharge(ctx.db, target.chargeId))
      .filter((p) => p.status === 'owed')
      .reduce((sum, p) => sum + dueCents(p), 0);
    return Math.min(cost, Math.max(0, transfer.amount - reversed) + inPaybacks + stillOwed);
  });
}

export async function previewRefund(ctx: FlowContext, paymentId: string, amountCents?: number) {
  const target = await loadTarget(ctx, paymentId);
  const amount = amountCents ?? target.refundableCents;
  checkRefundAmount(amount, target);
  return {
    preview: true as const,
    refundableCents: target.refundableCents,
    amountCents: amount,
    houseCostCents: await houseCost(ctx, paymentId, target, amount, target.refundedBeforeCents),
  };
}

const toDate = (v: unknown): Date | null => {
  const d = (v as { toDate?: () => Date } | null)?.toDate?.();
  return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
};

/** Tells the owners about a manager's refund. Never throws: the refund stands either way. */
async function tellOwners(
  ctx: FlowContext,
  req: RefundRequest,
  refund: RecordedRefund,
  marginRecorded: boolean,
): Promise<void> {
  // Nothing to tell about a refund Stripe failed or canceled: no money moved.
  if (refundFailed(refund.refundStatus)) return;
  try {
    const { tell } = await ownersToTell(ctx.houseId, ctx.house, req.initiatedByUid);
    const paidAt = toDate(ctx.payment.createdAt);
    const { title, body } = refundNoticeFor({
      staffName: await staffNameOf(req.initiatedByUid),
      amountCents: refund.amountCents,
      houseCostCents: refund.houseCostCents,
      paidOn: paidAt ? paymentDay(paidAt, ctx.house.timezone) : null,
      marginRecorded,
    });
    const delivery = await deliverToStaff(ctx.houseId, tell, title, body, 'paymentDashboard');
    await recordOwnerNotice(ctx.db, req, delivery);
  } catch (err) {
    logger.warn('refundRentPayment: owner notice not sent', {
      paymentId: req.paymentId,
      houseId: ctx.houseId,
      code: (err as { code?: unknown } | null)?.code ?? null,
    });
  }
}

export async function makeRefund(ctx: FlowContext, req: RefundRequest) {
  const recorded = await readRefundRecord(ctx.db, req);
  if (recorded.kind === 'done') {
    if (recorded.ownerNoticeOwed) {
      await tellOwners(ctx, req, recorded.refund, recorded.marginRecorded);
    }
    return { ...recorded.refund, replayed: true };
  }

  const intent = await retrieveIntent(ctx, req.paymentId);
  const chargeOf = intent.latest_charge;
  const adopted =
    recorded.kind === 'pending' && chargeOf && typeof chargeOf !== 'string'
      ? await withStripe(req, () => findRequestRefund(ctx.stripe, chargeOf.id, req.requestId))
      : null;

  // An adopted refund is recorded as Stripe made it; the checks ran before it.
  const target =
    adopted && chargeOf && typeof chargeOf !== 'string'
      ? chargeTarget(chargeOf)
      : await loadTarget(ctx, req.paymentId, intent);
  if (!adopted) checkRefundAmount(req.amountCents, target);
  const houseCostCents = await houseCost(
    ctx,
    req.paymentId,
    target,
    req.amountCents,
    adopted ? target.refundedBeforeCents - adopted.amount : target.refundedBeforeCents,
    adopted?.id,
  );

  const { callerTier } = await ownersToTell(ctx.houseId, ctx.house, req.initiatedByUid);
  const ownerNoticeOwed = callerTier !== 'owner';
  await claimRefundRecord(ctx.db, req, {
    chargeId: target.chargeId,
    initiatedByTier: callerTier,
    ownerNoticeOwed,
  });

  const stripeRefund = adopted ?? (await createRefundOnce(ctx.stripe, target.chargeId, req));
  const refund: RecordedRefund = {
    refundId: stripeRefund.id,
    refundStatus: stripeRefund.status ?? '',
    amountCents: req.amountCents,
    houseCostCents,
  };
  const marginRecorded = platformMarginOf(target.charge) !== null;
  await completeRefundRecord(ctx.db, req, refund, marginRecorded);
  logger.info('refundRentPayment: refunded', {
    paymentId: req.paymentId,
    houseId: ctx.houseId,
    refundId: refund.refundId,
    amountCents: refund.amountCents,
    houseCostCents: refund.houseCostCents,
    callerTier,
    adopted: adopted !== null,
  });
  if (ownerNoticeOwed) await tellOwners(ctx, req, refund, marginRecorded);
  return { ...refund, replayed: false };
}
