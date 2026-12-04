/**
 * The push the house's owners get when a rent refund fails after it was made
 * (refundFailure.ts): an ACH credit the resident's bank returned, a card the
 * issuer couldn't credit, or a refund canceled before it reached them. Stripe
 * put the money back in the platform balance, so the resident still has to be
 * refunded another way. It reaches a lock screen: amounts only, never the
 * resident's name.
 */

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export interface RefundFailureAmounts {
  /** The refund that failed. */
  amountCents: number;
  /** What the house is paid back for it (0 when nothing had been taken). */
  returnedCents: number;
  /** Whether that payback reached the house yet (else it is owed and retried). */
  returnedPaid: boolean;
  /** What came off the resident's rent balance again (0 when nothing had been put back). */
  takenBackCents: number;
  /** The payment's day ("Nov 3"), or null when the record has no date. */
  paidOn: string | null;
  supportEmail: string;
}

export function refundFailureNoticeFor(a: RefundFailureAmounts): { title: string; body: string } {
  const payment = a.paidOn ? `the ${a.paidOn} payment` : 'a rent payment';
  return {
    title: 'Refund failed',
    body:
      `The ${dollars(a.amountCents)} refund of ${payment} didn't reach the resident, ` +
      'so the money went back to Regroup.' +
      (a.returnedCents > 0
        ? ` The ${dollars(a.returnedCents)} taken from your balance for it ` +
          (a.returnedPaid ? 'has been returned.' : 'will be returned to you.')
        : '') +
      (a.takenBackCents > 0
        ? ` The ${dollars(a.takenBackCents)} put back on the resident's rent balance has come off again.`
        : '') +
      ` Refund the resident another way, or contact Regroup support at ${a.supportEmail}.`,
  };
}
