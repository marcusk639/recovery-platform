/**
 * Where a dispute stands for evidence (`paymentDisputes/{id}.evidenceState`):
 *
 * - pending: Regroup answers it. The hourly submitPaymentDisputeEvidence job
 *   stages the evidence and submits it before the deadline.
 * - submitted: answered by Regroup.
 * - closed: nothing to answer (decided, or already answered elsewhere).
 * - notContestable: an ACH dispute, final at once
 *   (https://docs.stripe.com/payments/ach-direct-debit, "Disputes").
 * - manual: not rent (an operator's subscription invoice); the platform
 *   answers it in the Stripe Dashboard.
 */
export type EvidenceState = 'pending' | 'submitted' | 'closed' | 'notContestable' | 'manual';

/** Statuses in which Stripe is waiting for an answer. */
export const AWAITING_RESPONSE: ReadonlySet<string> = new Set([
  'needs_response',
  'warning_needs_response',
]);

const isInquiry = (status: string | undefined): boolean =>
  typeof status === 'string' && status.startsWith('warning_');

/**
 * The state a record should hold after an event, given what it held
 * (`stored`, with the status it last recorded) and Stripe's current status.
 * An inquiry that escalates to a chargeback needs a new response
 * (https://docs.stripe.com/disputes/responding), so it becomes pending again.
 */
export function evidenceStateFor(
  stored: EvidenceState | undefined,
  storedStatus: string | undefined,
  status: string,
  method: string | null,
  isRent: boolean,
): EvidenceState {
  // A dispute that isn't rent is never Regroup's to answer, whatever the
  // record held: checked first, so no stored state can reopen it.
  if (!isRent) return 'manual';
  if (stored) {
    // Only an answered inquiry reopens: notContestable (ACH) is final.
    const answered = stored === 'submitted' || stored === 'closed';
    const escalated = isInquiry(storedStatus) && status === 'needs_response';
    if (!(answered && escalated)) return stored;
    return method === 'us_bank_account' ? 'notContestable' : 'pending';
  }
  if (method === 'us_bank_account' && !isInquiry(status)) return 'notContestable';
  return AWAITING_RESPONSE.has(status) ? 'pending' : 'closed';
}
