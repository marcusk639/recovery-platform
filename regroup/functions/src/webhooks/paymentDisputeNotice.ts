/**
 * The stages of a rent dispute and what the house's money staff are told at
 * each one.
 *
 * Rent is a destination charge, so the dispute lands on the platform: the
 * house can neither see nor answer it, and no notice asks it to. Pushes reach
 * a lock screen, so they carry amounts only, never a resident's name.
 *
 * - inquiry:    the bank asked about a payment; no money moved.
 * - chargeback: the bank took the money back from the platform pending its
 *               decision, and the house's share was taken back with it.
 * - achFinal:   a bank (ACH) reversal. These can't be contested, so it is final
 *               at once, like a lost dispute.
 * - won / lost: the bank's decision on a chargeback.
 */

/** The dispute webhook events this handles. */
export type DisputeEvent = 'created' | 'funds_withdrawn' | 'closed';
export type DisputeStage = 'inquiry' | 'chargeback' | 'achFinal' | 'won' | 'lost';

/** Statuses after which nothing about the dispute changes (paymentDisputeRecord.ts). */
const DECIDED = new Set(['won', 'lost', 'warning_closed', 'prevented']);

/** Statuses in which Stripe has taken the disputed money (transferReversals.ts). */
const MONEY_TAKEN = new Set(['needs_response', 'under_review', 'lost']);

/** The stage an event puts the dispute at, or null when the house needn't hear of it. */
export function disputeStage(
  event: DisputeEvent,
  status: string,
  method: string | null,
): DisputeStage | null {
  if (event === 'closed') {
    if (status === 'won') return 'won';
    if (status === 'lost') return 'lost';
    return null; // warning_closed: an inquiry that never escalated
  }
  // The status is Stripe's current one. Once the dispute is decided, only
  // the closed event tells it, so a late created or funds_withdrawn says
  // nothing. The exception is an ACH reversal, final from the start.
  if (method === 'us_bank_account' && MONEY_TAKEN.has(status)) return 'achFinal';
  if (DECIDED.has(status)) return null;
  if (event === 'created' && status.startsWith('warning_')) return 'inquiry';
  if (!MONEY_TAKEN.has(status)) return null;
  return 'chargeback';
}

/** Whether the stage's notice still has to go out, given the stages already told. */
export function noticeDue(stage: DisputeStage | null, sentBefore: readonly string[]): boolean {
  if (!stage || sentBefore.includes(stage)) return false;
  // The ACH notice already said the reversal is final and the rent is back.
  if (stage === 'lost' && sentBefore.includes('achFinal')) return false;
  return true;
}

const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;

export interface DisputeAmounts {
  /** The disputed amount. */
  amountCents: number;
  /** What was taken back from the house's balance for it (0 when nothing was). */
  takenCents: number;
  /** What the dispute put back on the resident's balance (lost or ACH; 0 when nothing). */
  restoredCents?: number;
  /** What a won dispute took back off the resident's balance again (0 when nothing). */
  undoneCents?: number;
  /** What a won dispute actually paid back to the house (0 when nothing was). */
  returnedCents?: number;
}

/** Title and body of the push to the house's money staff. */
export function houseNoticeFor(
  stage: DisputeStage,
  {
    amountCents,
    takenCents,
    restoredCents = 0,
    undoneCents = 0,
    returnedCents = 0,
  }: DisputeAmounts,
): { title: string; body: string } {
  const amount = dollars(amountCents);
  const taken = takenCents > 0 ? dollars(takenCents) : null;
  // Only what really went back: the refund cap can leave less, or nothing.
  const backOnBalance =
    restoredCents > 0
      ? ` ${dollars(restoredCents)} is back on the resident's balance so you can collect it.`
      : '';
  switch (stage) {
    case 'inquiry':
      return {
        title: 'Rent payment questioned',
        body: `A resident's bank asked about a ${amount} rent payment. Regroup answers the bank for you, and no money has moved.`,
      };
    case 'chargeback':
      return {
        title: 'Rent payment disputed',
        body:
          `A resident's bank disputed a ${amount} rent payment. Regroup handles it with the bank, so there's nothing you need to do.` +
          (taken
            ? ` ${taken} was taken back from your balance until the bank decides, which can take 2 to 3 months, and comes back if the bank rules for you.`
            : ''),
      };
    case 'achFinal':
      return {
        title: 'Bank payment reversed',
        body:
          `A resident's bank reversed a ${amount} bank payment. Bank reversals are final.` +
          (taken ? ` ${taken} was taken back from your balance.` : '') +
          backOnBalance,
      };
    case 'won':
      return {
        title: 'Dispute won',
        body:
          `The bank ruled for you on a ${amount} rent payment.` +
          (returnedCents > 0
            ? ` The ${dollars(returnedCents)} taken back from your balance has been returned.`
            : '') +
          (undoneCents > 0
            ? ` The ${dollars(undoneCents)} put back on the resident's balance has come off again.`
            : ''),
      };
    case 'lost':
      return {
        title: 'Dispute lost',
        body:
          `The bank ruled for the resident on a ${amount} rent payment.` +
          (taken ? ` The ${taken} taken back from your balance is not returned.` : '') +
          backOnBalance +
          " Regroup paid the bank's dispute fees.",
      };
  }
}
