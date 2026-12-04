/**
 * The lifecycle of a dispute on a rent payment: charge.dispute.created,
 * charge.dispute.funds_withdrawn and charge.dispute.closed.
 *
 * Stripe doesn't promise event order, and a failed event is redelivered for
 * days, so every step acts on the dispute as Stripe holds it NOW (retrieved
 * fresh), never on the payload, and does nothing once our record is closed.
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
 *    A win after that takes it back off again. That is a defensive path,
 *    not expected to run: Stripe documents ACH disputes as final
 *    (https://docs.stripe.com/payments/ach-direct-debit, "Disputes"), and its
 *    proof-of-authorization case is an inquiry, which never restores rent
 *    (same page, "Proof of authorization").
 * 3. Record and notice. Upsert paymentDisputes/{id} and tell the house's money
 *    staff once per stage; a stage counts as told only after its push went
 *    out. paymentDisputeRecord.ts, paymentDisputeNotice.ts.
 *
 * Only rent charges (a house transfer, or a house or guest in the metadata)
 * touch `payments`, rent or a house. A dispute on an operator's subscription
 * invoice, also a platform charge, is recorded and nothing else.
 *
 * The platform answers disputes and pays Stripe's dispute fees (owner decision
 * 2026-11-29); the house is told what happened, never asked to respond.
 */
import type * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { logger } from 'firebase-functions';
import { isResourceMissing } from '../util/stripe';
import { deliverToHouseAdmins } from '../util/notifications';
import {
  restoreTransferAfterWonDispute,
  reverseTransferForDispute,
  type EventContext,
} from './transferReversals';
import { NO_OWED, type OwedLedger } from './refundPayback';
import { rentRestoredFor, restoreDisputedRent, undoDisputedRent } from './disputeRentRestore';
import {
  CLOSED_STATUSES,
  markNoticeSent,
  recordDisputeStage,
  releaseNoticeClaim,
  storedDisputeStatus,
  type DisputePayment,
  type NoticeState,
} from './paymentDisputeRecord';
import { stageDisputeEvidence } from '../disputes/evidenceSubmit';
import { bucketStorage } from '../disputes/bucketStorage';
import {
  disputeStage,
  houseNoticeFor,
  type DisputeEvent,
  type DisputeStage,
} from './paymentDisputeNotice';

const errorTag = (err: unknown): string => {
  const e = err as { type?: unknown; code?: unknown } | null;
  return [
    typeof e?.type === 'string' ? e.type : 'Error',
    typeof e?.code === 'string' ? e.code : null,
  ]
    .filter(Boolean)
    .join(':');
};

export interface DisputeDeps {
  stripe: Stripe;
  db: admin.firestore.Firestore;
  ctx: EventContext;
  notify?: typeof deliverToHouseAdmins;
  /** Paybacks still owed for failed refunds on the charge (refundPaybackOwed.ts). */
  ledger?: OwedLedger;
  /** Stages the dispute's evidence (disputes/evidenceSubmit.ts); best effort. */
  stageEvidence?: (disputeId: string) => Promise<unknown>;
}

const idOf = (v: string | { id: string } | null | undefined): string | null =>
  typeof v === 'string' ? v : (v?.id ?? null);

/**
 * resource_missing is acknowledged only for an event that was never ours: it
 * names a connected account, or a livemode other than the deployed key's. For
 * a same-mode platform event it means a wrong key or account, so it is
 * rethrown and Stripe retries (the policy of transferReversals.ts).
 */
function notOurs(err: unknown, ctx: EventContext, what: string, disputeId: string): boolean {
  if (!isResourceMissing(err)) return false;
  const otherMode = ctx.livemode !== undefined && ctx.livemode !== ctx.deployedLivemode;
  if (!ctx.account && !otherMode) return false;
  logger.warn(`paymentDisputes: ${what} not found, event not ours; ignored`, {
    eventId: ctx.eventId,
    disputeId,
  });
  return true;
}

/** The dispute as Stripe holds it now, or null for an event that isn't ours. */
async function currentDispute(
  stripe: Stripe,
  dispute: Stripe.Dispute,
  ctx: EventContext,
): Promise<Stripe.Dispute | null> {
  try {
    return await stripe.disputes.retrieve(dispute.id);
  } catch (err) {
    if (notOurs(err, ctx, 'dispute', dispute.id)) return null;
    throw err;
  }
}

/** The disputed payment's facts, or null for a charge that isn't ours. */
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
    // Checked here too: an inquiry takes no money, so transferReversals never
    // looked the charge up for it.
    if (notOurs(err, ctx, 'charge', dispute.id)) return null;
    throw err;
  }
  const transferId = idOf(charge.transfer);
  const reversal = transferId
    ? (await stripe.transfers.listReversals(transferId, { limit: 100 })).data.find(
        (r) => r.metadata?.disputeId === dispute.id,
      )
    : undefined;
  const houseId = charge.metadata?.houseId || null;
  return {
    chargeId,
    paymentIntentId: idOf(charge.payment_intent),
    houseId,
    method: charge.payment_method_details?.type ?? null,
    takenCents: reversal?.amount ?? 0,
    isRent: Boolean(transferId || houseId || charge.metadata?.guestId),
  };
}

export async function handlePaymentDisputeEvent(
  event: DisputeEvent,
  payload: Stripe.Dispute,
  {
    stripe,
    db,
    ctx,
    notify = deliverToHouseAdmins,
    ledger = NO_OWED,
    stageEvidence = (id) => stageDisputeEvidence({ db, stripe, storage: bucketStorage() }, id),
  }: DisputeDeps,
): Promise<void> {
  const dispute = await currentDispute(stripe, payload, ctx);
  if (!dispute) return;
  const recordClosed = CLOSED_STATUSES.has((await storedDisputeStatus(db, dispute.id)) ?? '');

  // Money. A win returns what was taken. Otherwise take the share if the
  // dispute holds the money (a no-op for inquiries, once per dispute; a lost
  // close also covers created and funds_withdrawn events that never came),
  // unless our record is already closed.
  let returnedCents = 0;
  if (dispute.status === 'won') {
    returnedCents = await restoreTransferAfterWonDispute(stripe, dispute, ctx, ledger);
  } else if (!recordClosed) {
    await reverseTransferForDispute(stripe, dispute, ctx, ledger);
  }

  const payment = await disputedPayment(stripe, dispute, ctx);
  if (!payment) return;
  // Only rent disputes have a house to tell, so only they get a stage.
  const stage = payment.isRent ? disputeStage(event, dispute.status ?? '', payment.method) : null;

  // Rent, for rent charges only.
  let restoredCents = 0;
  let undoneCents = 0;
  if (payment.isRent && payment.paymentIntentId) {
    if (stage === 'achFinal' || stage === 'lost') {
      await restoreDisputedRent(db, payment.paymentIntentId, dispute.id, dispute.amount);
      restoredCents = await rentRestoredFor(db, payment.paymentIntentId, dispute.id);
    } else if (dispute.status === 'won') {
      undoneCents = await undoDisputedRent(db, payment.paymentIntentId, dispute.id);
    }
  }

  const notice = await recordDisputeStage(db, dispute, payment, stage);
  await tellHouse({ db, notify }, dispute, payment, stage, notice, {
    restoredCents,
    undoneCents,
    returnedCents,
  });
  // Evidence last, best effort and bounded: the notice is already out, the
  // hourly job stages it too if this fails or is slow, and nothing here may
  // fail the event (staging is skipped when the notice step throws; the job
  // covers that too).
  if (payment.isRent && event !== 'closed') await stageQuietly(stageEvidence, dispute.id);
}

/** Tells the house's money staff about the stage, once (see the header). */
async function tellHouse(
  { db, notify }: { db: admin.firestore.Firestore; notify: typeof deliverToHouseAdmins },
  dispute: Stripe.Dispute,
  payment: DisputePayment,
  stage: DisputeStage | null,
  notice: NoticeState,
  {
    restoredCents,
    undoneCents,
    returnedCents,
  }: { restoredCents: number; undoneCents: number; returnedCents: number },
): Promise<void> {
  if (notice === 'held') {
    // Another event is sending this stage. Fail so Stripe retries: by then it
    // is told, or that event's claim has expired and this one sends it.
    throw new Error(`paymentDisputes: ${stage} notice held by another event (${dispute.id})`);
  }
  if (notice !== 'due' || !stage) return;
  if (!payment.houseId) {
    logger.warn('paymentDisputes: no houseId on the charge; house not told', {
      disputeId: dispute.id,
      stage,
    });
    await markNoticeSent(db, dispute.id, stage);
    return;
  }
  const { title, body } = houseNoticeFor(stage, {
    amountCents: dispute.amount,
    takenCents: payment.takenCents,
    restoredCents,
    undoneCents,
    returnedCents,
  });
  // Any failure before the stage is marked releases the claim, so the retry
  // (the 500 below) sends it rather than finding it held.
  let marked = false;
  try {
    const delivery = await notify(payment.houseId, title, body, 'paymentDashboard');
    if (delivery.outcome === 'failed') {
      throw new Error(`paymentDisputes: ${stage} notice not delivered (${dispute.id})`);
    }
    if (delivery.outcome === 'noRecipients') {
      logger.warn('paymentDisputes: house has no reachable staff; notice marked told', {
        disputeId: dispute.id,
        houseId: payment.houseId,
        stage,
      });
    }
    await markNoticeSent(db, dispute.id, stage);
    marked = true;
  } finally {
    if (!marked) await releaseNoticeClaim(db, dispute.id, stage);
  }
}

/** How long the webhook waits for staging before leaving it to the hourly job. */
export const STAGE_WAIT_MS = 15_000;

async function stageQuietly(
  stageEvidence: (id: string) => Promise<unknown>,
  disputeId: string,
): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), STAGE_WAIT_MS);
  });
  try {
    const outcome = await Promise.race([stageEvidence(disputeId), timeout]);
    if (outcome === 'timeout') logger.warn('dispute_evidence.stage_slow', { disputeId });
  } catch (err) {
    logger.warn('dispute_evidence.stage_failed', { disputeId, error: errorTag(err) });
  } finally {
    clearTimeout(timer);
  }
}
