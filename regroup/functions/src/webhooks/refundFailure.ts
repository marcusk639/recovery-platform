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
 * 1. Money: record what was reversed for the refund as owed to the house and
 *    try the transfer (refundPaybackPay.ts). A transfer Stripe refuses or
 *    doesn't answer (the platform's available balance is short) stays owed
 *    for scheduled/refundPaybackRetry.ts and never holds up the rest (owner
 *    decision 2026-12-02, "Split them").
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
import { owedLedgerIn, refundDidFail, type OwedLedger } from './refundPayback';
import { oweFailedRefundShare } from './refundPaybackPay';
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
  ledger?: OwedLedger;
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
  { stripe, db, ctx, tellOwners = tellOwnersByPush, ledger = owedLedgerIn(db) }: RefundFailureDeps,
): Promise<void> {
  const refund = await currentRefund(stripe, payload.id, ctx);
  if (!refund || !refundDidFail(refund.status)) return;
  const chargeId = idOf(refund.charge);
  if (!chargeId) return;
  const charge = await retrieveChargeOrNull(stripe, chargeId, ctx);
  if (!charge) return;

  const payback = await oweFailedRefundShare(stripe, db, ledger, charge, refund);
  const returnedCents = payback.cents;
  await markRentRefundFailed(db, refund);

  const paymentIntentId = idOf(charge.payment_intent);
  if (!paymentIntentId) return;
  const record = await reconcileRent(stripe, db, paymentIntentId, chargeId, refund, returnedCents);
  logger.info('refundFailure: recorded a failed refund', {
    chargeId,
    refundId: refund.id,
    status: refund.status,
    failureReason: refund.failure_reason ?? null,
    returnedCents: record.returnedCents,
    paybackPaid: payback.paid,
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
  let delivered = false;
  try {
    const delivery = await tellOwners(record.houseId, record.paidAt, {
      amountCents: refund.amount,
      returnedCents: record.returnedCents,
      returnedPaid: payback.paid,
      takenBackCents: record.takenBackCents,
    });
    if (delivery.outcome === 'failed') {
      throw new Error(`refundFailure: owners' notice not delivered (${refund.id})`);
    }
    delivered = true;
    await markFailureNoticeSent(db, paymentIntentId, refund.id, delivery.outcome);
  } catch (err) {
    if (!delivered) {
      await releaseFailureNotice(db, paymentIntentId, refund.id);
      throw err;
    }
    // Told, but not recorded: keep the claim (it expires) rather than fail the
    // event and push again.
    logger.error('refundFailure: notice sent but not recorded', { refundId: refund.id });
  }
}

/** The charge's refunds that reached, or may still reach, the resident. */
async function liveRefundedCents(stripe: Stripe, chargeId: string): Promise<number> {
  const refunds = (await stripe.refunds.list({ charge: chargeId, limit: 100 })).data;
  return refunds.filter((r) => !refundDidFail(r.status)).reduce((sum, r) => sum + r.amount, 0);
}

const STALE_RETRIES = 3;
const STALE_WAIT_MS = 600;

/**
 * Records the failure against a live read of the charge's refunds. A read
 * that a concurrent restore overtook is retried (a restore's time is rounded
 * up to the next second, so this waits briefly); after that the event fails
 * and Stripe redelivers it.
 */
async function reconcileRent(
  stripe: Stripe,
  db: admin.firestore.Firestore,
  paymentIntentId: string,
  chargeId: string,
  refund: Stripe.Refund,
  returnedCents: number,
) {
  for (let attempt = 1; ; attempt += 1) {
    const readAtMs = Date.now();
    const refundedCents = await liveRefundedCents(stripe, chargeId);
    const record = await recordFailedRefund(db, paymentIntentId, refund, {
      refundedCents,
      returnedCents,
      readAtMs,
    });
    if (!record.stale) return record;
    if (attempt >= STALE_RETRIES) {
      throw new Error(`refundFailure: refunds kept changing during the reconcile (${refund.id})`);
    }
    await new Promise((resolve) => setTimeout(resolve, STALE_WAIT_MS));
  }
}
