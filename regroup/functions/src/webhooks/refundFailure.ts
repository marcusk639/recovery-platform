/**
 * A rent refund that fails after it was made: refund.failed, or
 * charge.refund.updated with a failed or canceled refund (both are sent;
 * confirmed in test mode 2026-12-01, and refund.failed is the documented one,
 * https://docs.stripe.com/refunds#failed-refunds). App and Dashboard refunds
 * alike. An ACH refund can fail days later, when the resident's bank returns
 * the credit; a card refund can fail when the issuer can't credit the card.
 *
 * Acts on the refund as Stripe holds it now (retrieved fresh), never on the
 * payload. In this order, each step idempotent and keyed by the refund id, so
 * a failure releases the event for a retry that repeats nothing:
 * 1. Money: pay the house back exactly what was reversed for the refund
 *    (refundPayback.ts).
 * 2. Rent and record: undo the refund's restore on the resident's balance and
 *    record the failure on the payment (refundFailureRent.ts), then mark the
 *    app's audit record `refund_failed`.
 * 3. Notice: tell the house's owners once, amounts only (refundFailureNotice.ts).
 *    A notice claimed by another delivery fails this one (500) so Stripe
 *    retries it; a failed push releases the claim and fails too.
 */
import * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isResourceMissing } from '../util/stripe';
import { deliverToStaff, type HouseDelivery } from '../util/staffDelivery';
import { houseOwnerRecipients } from '../util/staffRecipients';
import { supportAddress } from '../util/supportAddress';
import { paymentDay } from '../refunds/refundNotice';
import { retrieveChargeOrNull, type EventContext } from './transferReversals';
import { refundDidFail, returnFailedRefundShare } from './refundPayback';
import {
  markFailureNoticeSent,
  markRentRefundFailed,
  recordFailedRefund,
  releaseFailureNotice,
} from './refundFailureRent';
import { refundFailureNoticeFor, type RefundFailureAmounts } from './refundFailureNotice';

export type TellOwners = (
  houseId: string,
  paidAt: Date | null,
  amounts: Omit<RefundFailureAmounts, 'paidOn' | 'supportEmail'>,
) => Promise<HouseDelivery>;

export interface RefundFailureDeps {
  stripe: Stripe;
  db: admin.firestore.Firestore;
  ctx: EventContext;
  tellOwners?: TellOwners;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

/** The owners of the house: owner-tier records plus superAdminId (refundNotice.ts). */
const tellOwnersByPush: TellOwners = async (houseId, paidAt, amounts) => {
  const house = (await admin.firestore().collection('houses').doc(houseId).get()).data() ?? {};
  const owners = await houseOwnerRecipients(houseId, house);
  const { title, body } = refundFailureNoticeFor({
    ...amounts,
    paidOn: paidAt ? paymentDay(paidAt, house.timezone) : null,
    supportEmail: supportAddress(),
  });
  return deliverToStaff(houseId, owners, title, body, 'paymentDashboard');
};

/** The refund as Stripe holds it now, or null for an event that was never ours. */
async function currentRefund(
  stripe: Stripe,
  refundId: string,
  ctx: EventContext,
): Promise<Stripe.Refund | null> {
  try {
    return await stripe.refunds.retrieve(refundId);
  } catch (err) {
    const otherMode = ctx.livemode !== undefined && ctx.livemode !== ctx.deployedLivemode;
    if (isResourceMissing(err) && (ctx.account || otherMode)) {
      logger.warn('refundFailure: refund not found, event not ours; ignored', {
        eventId: ctx.eventId,
        refundId,
      });
      return null;
    }
    throw err;
  }
}

export async function handleRefundFailed(
  payload: Pick<Stripe.Refund, 'id'>,
  { stripe, db, ctx, tellOwners = tellOwnersByPush }: RefundFailureDeps,
): Promise<void> {
  const refund = await currentRefund(stripe, payload.id, ctx);
  if (!refund || !refundDidFail(refund.status)) return;
  const chargeId = idOf(refund.charge);
  if (!chargeId) return;
  const charge = await retrieveChargeOrNull(stripe, chargeId, ctx);
  if (!charge) return;

  const returnedCents = await returnFailedRefundShare(stripe, charge, refund);
  await markRentRefundFailed(db, refund);

  const paymentIntentId = idOf(charge.payment_intent);
  if (!paymentIntentId) return;
  const record = await recordFailedRefund(db, paymentIntentId, refund, {
    refundedCents: charge.amount_refunded ?? 0,
    returnedCents,
  });
  logger.info('refundFailure: recorded a failed refund', {
    chargeId,
    refundId: refund.id,
    status: refund.status,
    failureReason: refund.failure_reason ?? null,
    returnedCents: record.returnedCents,
    takenBackCents: record.takenBackCents,
    notice: record.notice,
  });

  if (record.notice === 'held') {
    throw new Error(`refundFailure: notice held by another event (${refund.id})`);
  }
  if (record.notice !== 'due') return;
  if (!record.houseId) {
    logger.warn('refundFailure: no houseId on the payment; owners not told', {
      refundId: refund.id,
    });
    await markFailureNoticeSent(db, paymentIntentId, refund.id, 'noHouse');
    return;
  }
  let marked = false;
  try {
    const delivery = await tellOwners(record.houseId, record.paidAt, {
      amountCents: refund.amount,
      returnedCents: record.returnedCents,
      takenBackCents: record.takenBackCents,
    });
    if (delivery.outcome === 'failed') {
      throw new Error(`refundFailure: owners' notice not delivered (${refund.id})`);
    }
    await markFailureNoticeSent(db, paymentIntentId, refund.id, delivery.outcome);
    marked = true;
  } finally {
    if (!marked) await releaseFailureNotice(db, paymentIntentId, refund.id);
  }
}
