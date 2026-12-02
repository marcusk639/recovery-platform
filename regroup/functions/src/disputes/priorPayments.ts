/**
 * The resident's earlier payments the rent ledger cites to the card issuer:
 * only what Stripe itself vouches for.
 *
 * The payments collection also holds payments house staff record by hand
 * (cash, check, Venmo, Zelle: mobile recordManualPayment), and the rules let a
 * house manager create a payments doc with any fields, so a Firestore doc
 * alone proves nothing. Candidates are docs the Stripe webhook wrote (the id is
 * the stripePaymentIntentId) that the record doesn't already show refunded or
 * disputed; the latest PRIOR_PAYMENTS_CITED are looked up in Stripe, and each
 * is cited only if Stripe has it succeeded, for this resident
 * (metadata.guestId), with its charge neither disputed nor refunded, and with
 * Stripe's amount and date. A payment Stripe doesn't know is left out; any
 * other Stripe error propagates, so the caller retries rather than under-cite.
 */
import type * as admin from 'firebase-admin';
import type Stripe from 'stripe';
import { isResourceMissing } from '../util/stripe';

/** How many earlier payments are checked with Stripe and cited, the latest ones. */
export const PRIOR_PAYMENTS_CITED = 12;
/** How many of the resident's payments docs are read to pick them from. */
const PRIOR_PAYMENTS_READ = 200;

export interface PriorPayment {
  at: Date;
  amountCents: number;
}

const millisOf = (value: unknown): number => {
  const toMillis = (value as { toMillis?: () => number } | null)?.toMillis;
  return typeof toMillis === 'function' ? toMillis.call(value) : 0;
};

const isStripeCandidate = (id: string, d: Record<string, unknown>): boolean =>
  d.stripePaymentIntentId === id &&
  d.status === 'succeeded' &&
  d.disputed !== true &&
  !(Number(d.refundedAmountCents) > 0);

/** The payment as Stripe holds it, or null when Stripe doesn't vouch for it. */
async function vouched(stripe: Stripe, id: string, guestId: string): Promise<PriorPayment | null> {
  let intent: Stripe.PaymentIntent;
  try {
    intent = await stripe.paymentIntents.retrieve(id, { expand: ['latest_charge'] });
  } catch (err) {
    if (isResourceMissing(err)) return null;
    throw err;
  }
  const charge = intent.latest_charge;
  if (intent.status !== 'succeeded' || intent.metadata?.guestId !== guestId) return null;
  if (!charge || typeof charge === 'string') return null;
  if (charge.disputed || charge.refunded || charge.amount_refunded > 0) return null;
  if (!(charge.amount > 0)) return null;
  return { at: new Date(intent.created * 1000), amountCents: charge.amount };
}

export async function verifiedPriorPayments(
  { db, stripe }: { db: admin.firestore.Firestore; stripe: Stripe },
  guestId: string,
  disputedPaymentId: string | null,
): Promise<PriorPayment[]> {
  // One query on guestId (no composite index); the rest in memory.
  const snap = await db
    .collection('payments')
    .where('guestId', '==', guestId)
    .limit(PRIOR_PAYMENTS_READ)
    .get();
  const latest = snap.docs
    .filter((doc) => doc.id !== disputedPaymentId && isStripeCandidate(doc.id, doc.data()))
    .sort((a, b) => millisOf(b.data().createdAt) - millisOf(a.data().createdAt))
    .slice(0, PRIOR_PAYMENTS_CITED);
  const checked = await Promise.all(latest.map((doc) => vouched(stripe, doc.id, guestId)));
  return checked
    .filter((p): p is PriorPayment => p !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}
