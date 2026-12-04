/**
 * Rent refunds from the Payment Dashboard: the refundRentPayment callable
 * (regroup/functions callable/refundRentPayment.ts). Owners and managers only;
 * the server checks again. Amounts are cents both ways.
 *
 * Stripe refunds the resident from the platform, and Stripe's webhook then
 * takes the house's share back from the house's balance: the refund, less
 * Regroup's fee, plus Stripe's processing cost, which Stripe doesn't return.
 * The preview tells the house that figure before it confirms.
 */
import { collection, doc } from '@react-native-firebase/firestore';
import { httpsCallable } from '@react-native-firebase/functions';
import { firestore, functions } from '../../firebase-setup';
import type { RentPayment } from './payments';

/** Server-only audit records; the app only borrows the collection's auto-ids. */
const rentRefundsCollection = collection(firestore, 'rentRefunds');

export type RefundReason = 'requested_by_customer' | 'duplicate' | 'other';

export interface RefundPreview {
  refundableCents: number;
  amountCents: number;
  /** What the refund takes from the house's balance. */
  houseCostCents: number;
}

export interface RefundResult {
  refundId: string;
  refundStatus: string;
  amountCents: number;
  houseCostCents: number;
  replayed: boolean;
}

/**
 * One id per refund the user confirms, made before the call and sent again
 * on a retry, so the server never refunds twice (an auto-id; nothing is read
 * or written).
 */
export const newRefundRequestId = (): string => doc(rentRefundsCollection).id;

/**
 * Request ids of refunds the server hasn't answered for sure (a timeout, a
 * dropped connection, `unavailable`), by payment and amount. The refund may
 * have been made, so trying the same refund again, from the same modal or
 * after closing it, must send the same id, which the server answers from its
 * record instead of refunding again. Cleared once the answer is certain.
 */
const unsettled = new Map<string, string>();
const pinKey = (paymentId: string, amountCents: number) => `${paymentId}:${amountCents}`;

/** The id an unanswered attempt at this refund used, else a new one, kept until settled. */
export function refundRequestIdFor(paymentId: string, amountCents: number): string {
  const key = pinKey(paymentId, amountCents);
  const id = unsettled.get(key) ?? newRefundRequestId();
  unsettled.set(key, id);
  return id;
}

/** Forgets the id once the server refunded or refused for sure. */
export function settleRefundRequest(paymentId: string, amountCents: number): void {
  unsettled.delete(pinKey(paymentId, amountCents));
}

const DEFINITIVE_REFUSALS = [
  'failed-precondition',
  'out-of-range',
  'invalid-argument',
  'permission-denied',
  'unauthenticated',
  'not-found',
];

/** Whether the server refused for sure (no refund made), so a new attempt may use a new id. */
export function isDefinitiveRefusal(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && DEFINITIVE_REFUSALS.includes(code.replace(/^functions\//, ''));
}

/** Whether the dashboard offers Refund for this record. The server decides again. */
export function canRefundPayment(
  payment: Pick<
    RentPayment,
    'id' | 'status' | 'stripePaymentIntentId' | 'disputed' | 'amount' | 'refundedAmountCents'
  >,
): boolean {
  return (
    payment.status === 'succeeded' &&
    // Manual (cash, check) records have no PaymentIntent to refund.
    payment.stripePaymentIntentId === payment.id &&
    payment.disputed !== true &&
    (payment.refundedAmountCents ?? 0) < payment.amount
  );
}

export async function previewRentRefund(
  paymentId: string,
  amountCents?: number,
): Promise<RefundPreview> {
  const result = await httpsCallable(
    functions,
    'refundRentPayment',
  )({
    paymentId,
    preview: true,
    ...(amountCents === undefined ? {} : { amountCents }),
  });
  return result.data as RefundPreview;
}

export async function refundRentPayment(params: {
  paymentId: string;
  amountCents: number;
  requestId: string;
  reason: RefundReason;
}): Promise<RefundResult> {
  const result = await httpsCallable(functions, 'refundRentPayment')(params);
  return result.data as RefundResult;
}

export const REFUND_FAILED_MESSAGE = "Couldn't refund this payment. Please try again.";

/** The address the site publishes; the server's own (SUPPORT_EMAIL) wins when it sends one. */
const DEFAULT_SUPPORT_EMAIL = 'admin@regroup-app.com';
const PLAUSIBLE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * A disputed payment is support's to settle, never a refund (owner decision
 * 2026-12-01). The server refuses it with `details.reason: 'disputed'` and
 * the support address.
 */
export function disputedRefundMessage(supportEmail: unknown): string {
  const address =
    typeof supportEmail === 'string' && PLAUSIBLE_EMAIL.test(supportEmail)
      ? supportEmail
      : DEFAULT_SUPPORT_EMAIL;
  return (
    "This payment is disputed with the resident's bank, so it can't be refunded here. " +
    `Contact Regroup support at ${address}.`
  );
}

/**
 * What a failed refund or preview tells the user. The server's refusals
 * (failed-precondition, out-of-range, invalid-argument, permission-denied,
 * unavailable) carry messages written for the user; anything else, or a
 * network failure, gets a generic one. A disputed payment gets the app's
 * own words, naming support.
 */
export function refundErrorMessage(error: unknown): string {
  const err = (error ?? {}) as { code?: unknown; message?: unknown; details?: unknown };
  // Bare from @react-native-firebase, "functions/"-prefixed from the web SDK.
  const code = typeof err.code === 'string' ? err.code.replace(/^functions\//, '') : '';
  const details = (err.details ?? {}) as { reason?: unknown; supportEmail?: unknown };
  if (code === 'failed-precondition' && details.reason === 'disputed') {
    return disputedRefundMessage(details.supportEmail);
  }
  const message =
    typeof err.message === 'string' ? err.message.replace(/^\[[^\]]+\]\s*/, '').trim() : '';
  const userFacing = [
    'failed-precondition',
    'out-of-range',
    'invalid-argument',
    'permission-denied',
    'unavailable',
  ];
  return userFacing.includes(code) && message ? message : REFUND_FAILED_MESSAGE;
}
