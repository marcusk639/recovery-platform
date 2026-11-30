/**
 * The lifecycle of a dispute on a rent payment: charge.dispute.created,
 * charge.dispute.funds_withdrawn and charge.dispute.closed.
 *
 * Order, every step idempotent, so a failure releases the event for a retry
 * that repeats nothing:
 * 1. Money. While the dispute holds the money, pull the house's share back
 *    (once per dispute; funds_withdrawn catches an inquiry that escalates
 *    after its created event took nothing, and a lost close covers both if
 *    they never arrived). On a won dispute, return exactly what was pulled.
 *    transferReversals.ts.
 * 2. Rent. When the payment is lost for good (a lost dispute, or an ACH
 *    reversal, which can't be contested), put it back on the resident's
 *    balance. disputeRentRestore.ts.
 * 3. Record and notice. Upsert paymentDisputes/{id} and tell the house's money
 *    staff once per stage. paymentDisputeRecord.ts, paymentDisputeNotice.ts.
 *
 * The platform answers disputes and pays Stripe's dispute fees (owner decision
 * 2026-11-29); the house is told what happened, never asked to respond.
 */
import type * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isResourceMissing } from '../util/stripe';
import { sendFcmToHouseAdmins } from '../util/notifications';
import {
  restoreTransferAfterWonDispute,
  reverseTransferForDispute,
  type EventContext,
} from './transferReversals';
import { restoreDisputedRent } from './disputeRentRestore';
import { recordDisputeStage, type DisputePayment } from './paymentDisputeRecord';
import { disputeStage, houseNoticeFor, type DisputeEvent } from './paymentDisputeNotice';

export interface DisputeDeps {
  stripe: Stripe;
  db: admin.firestore.Firestore;
  ctx: EventContext;
  notify?: typeof sendFcmToHouseAdmins;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

/** The disputed payment's facts, or null for a charge this key can't see (not ours). */
async function disputedPayment(
  stripe: Stripe,
  dispute: Stripe.Dispute,
  ctx: EventContext,
): Promise<DisputePayment | null> {
  const chargeId = idOf(dispute.charge);
  if (!chargeId) return null;
  let charge: Stripe.Charge;
  try {
    charge = await stripe.charges.retrieve(chargeId);
  } catch (err) {
    // transferReversals already rethrew this for a same-mode platform event,
    // so reaching here means the event was never ours.
    if (!isResourceMissing(err)) throw err;
    logger.warn('paymentDisputes: charge not found, event not ours; not recorded', {
      eventId: ctx.eventId,
      disputeId: dispute.id,
    });
    return null;
  }
  const transferId = idOf(charge.transfer);
  const reversal = transferId
    ? (await stripe.transfers.listReversals(transferId, { limit: 100 })).data.find(
        (r) => r.metadata?.disputeId === dispute.id,
      )
    : undefined;
  return {
    chargeId,
    paymentIntentId: idOf(charge.payment_intent),
    houseId: charge.metadata?.houseId || null,
    method: charge.payment_method_details?.type ?? null,
    takenCents: reversal?.amount ?? 0,
  };
}

export async function handlePaymentDisputeEvent(
  event: DisputeEvent,
  dispute: Stripe.Dispute,
  { stripe, db, ctx, notify = sendFcmToHouseAdmins }: DisputeDeps,
): Promise<void> {
  // Anything but a win: take the share if the dispute holds the money (a no-op
  // for inquiries, and once per dispute). On a lost close it also covers a
  // created or funds_withdrawn event that never arrived.
  if (event === 'closed' && dispute.status === 'won') {
    await restoreTransferAfterWonDispute(stripe, dispute, ctx);
  } else {
    await reverseTransferForDispute(stripe, dispute, ctx);
  }

  const payment = await disputedPayment(stripe, dispute, ctx);
  if (!payment) return;
  const stage = disputeStage(event, dispute.status ?? '', payment.method);

  if ((stage === 'achFinal' || stage === 'lost') && payment.paymentIntentId) {
    await restoreDisputedRent(db, payment.paymentIntentId, dispute.id, dispute.amount);
  }

  const due = await recordDisputeStage(db, dispute, payment, stage);
  if (!due || !stage) return;
  if (!payment.houseId) {
    logger.warn('paymentDisputes: no houseId on the charge; house not told', {
      disputeId: dispute.id,
      stage,
    });
    return;
  }
  const { title, body } = houseNoticeFor(stage, {
    amountCents: dispute.amount,
    takenCents: payment.takenCents,
  });
  await notify(payment.houseId, title, body, 'paymentDashboard');
}
