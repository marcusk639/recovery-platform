import { HttpsError, onCall } from '../util/sentry/https';
import * as admin from 'firebase-admin';
import { z } from 'zod';
import { parseInput } from '../validation';
import { assertHouseMoneyStaff, type HouseAdminFields } from '../util/houseAuth';
import { refuseDemoAccount } from '../util/demoAccount';
import { createStripeClient } from '../util/stripe';
import { STRIPE_SECRET_KEY } from '../config';
import { REFUND_REASONS } from '../refunds/stripeRefund';
import {
  makeRefund,
  previewRefund,
  type FlowContext,
  type HouseFields,
} from '../refunds/refundFlow';

const ID = /^[A-Za-z0-9_-]+$/;
/** $100,000, the app's own payment bound: a guard against dollars sent as cents. */
const MAX_REFUND_CENTS = 10_000_000;

const refundSchema = z.object({
  paymentId: z.string().min(1).max(200).regex(ID),
  amountCents: z.number().int().positive().max(MAX_REFUND_CENTS).optional(),
  // One per refund the app confirms, sent again on its retries (refundRecord.ts).
  requestId: z.string().min(8).max(64).regex(ID).optional(),
  reason: z.enum(REFUND_REASONS).default('requested_by_customer'),
  preview: z.boolean().default(false),
});

/**
 * House money staff (owner or manager, never a peer leader or resident) refund
 * a rent payment, whole or in part, from the Payment Dashboard (disputes
 * design §3, PR 4). With `preview: true` it only reports what can be refunded
 * and what the refund would take from the house's balance, for the confirm
 * step.
 *
 * Stripe pays the refund from the platform balance, and the existing
 * charge.refunded webhook reverses the house's share (the rent less Regroup's
 * margin: houseShare.ts) and puts the rent back on the resident's balance
 * (refundRestore.ts), exactly as for a Dashboard refund. So no
 * reverse_transfer here. A manager's refund is pushed to the owners.
 *
 * Not entitlement-gated, like every payments path (.claude/rules/
 * regroup-paywall.md): a lapsed operator must still be able to give a
 * resident their money back.
 */
export const refundRentPayment = onCall({ secrets: [STRIPE_SECRET_KEY] }, async (request) => {
  refuseDemoAccount(request.auth);
  if (!request.auth) throw new HttpsError('unauthenticated', 'Login required');
  const uid = request.auth.uid;
  const input = parseInput(refundSchema, request.data);
  if (!input.preview && (input.amountCents === undefined || input.requestId === undefined)) {
    throw new HttpsError('invalid-argument', 'A refund needs an amount and a request id.');
  }

  const db = admin.firestore();
  const paymentSnap = await db.collection('payments').doc(input.paymentId).get();
  const houseId = paymentSnap.exists ? paymentSnap.get('houseId') : undefined;
  if (typeof houseId !== 'string' || houseId.length === 0) {
    throw new HttpsError('not-found', 'Payment not found');
  }
  const houseSnap = await db.collection('houses').doc(houseId).get();
  if (!houseSnap.exists) throw new HttpsError('not-found', 'Payment not found');
  const house = (houseSnap.data() ?? {}) as HouseFields & HouseAdminFields;
  await assertHouseMoneyStaff(
    uid,
    houseId,
    house,
    "Only the house's owner or a manager can refund rent.",
  );

  const ctx: FlowContext = {
    db,
    stripe: createStripeClient(),
    houseId,
    house,
    payment: paymentSnap.data() ?? {},
  };
  if (input.preview) return previewRefund(ctx, input.paymentId, input.amountCents);
  return makeRefund(ctx, {
    paymentId: input.paymentId,
    requestId: input.requestId as string,
    houseId,
    amountCents: input.amountCents as number,
    reason: input.reason,
    initiatedByUid: uid,
  });
});
