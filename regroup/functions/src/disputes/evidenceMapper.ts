/**
 * The evidence Regroup stages and submits for a rent dispute: the neutral rent
 * ledger only (owner decision 2026-11-29).
 *
 * Pure: the loader (evidenceSources.ts) reads Firestore and uploads files and
 * hands this raw documents and Stripe file ids. Fields are picked by
 * allowlist, so nothing else a record holds can reach the card issuer: never
 * recovery or health data, check-ins, chores, drug tests or intake, and never
 * the house's name, which can say what kind of home it is. A document (the
 * lease, messages) is attached only when house money staff attached it to
 * this dispute; it arrives here as a Stripe file id with its kind.
 */
import type Stripe from 'stripe';

export type StaffEvidenceKind = 'lease' | 'communication' | 'other';

export interface EvidenceSources {
  /** The disputed amount, in cents. */
  disputedAmountCents: number;
  /** When the disputed payment succeeded (payments/{id}.createdAt). */
  disputedPaymentAt: Date | null;
  /** The resident's guests doc as stored; only allowlisted fields are read. */
  guest: Record<string, unknown> | null;
  /** The resident's earlier payments Stripe confirmed (not the disputed one). */
  priorPayments: Array<{ at: Date; amountCents: number }>;
  /** What has already been refunded on the disputed payment, in cents. */
  refundedCents: number;
  /** Files house money staff attached to this dispute, already uploaded to Stripe. */
  staffFiles: Array<{ kind: StaffEvidenceKind; stripeFileId: string }>;
}

/** How many earlier payments the ledger lists (the most recent ones). */
const LEDGER_PAYMENTS = 12;

const FILE_FIELD: Record<
  StaffEvidenceKind,
  'service_documentation' | 'customer_communication' | 'uncategorized_file'
> = {
  lease: 'service_documentation',
  communication: 'customer_communication',
  other: 'uncategorized_file',
};

const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
const day = (at: Date): string => at.toISOString().slice(0, 10);
const dollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`;
const isoDay = (value: unknown): string | null => {
  const s = text(value);
  return s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};

/**
 * The ledger says only what the platform can vouch for: who paid is not
 * known (money staff can take a payment for a resident, and any card can pay
 * it), the move-in date is the house's record, and earlier payments are only
 * ones Stripe confirmed (priorPayments.ts), so no total is claimed.
 */
function ledger(src: EvidenceSources): string {
  const lines: string[] = [];
  const movedIn = isoDay(src.guest?.moveInDate);
  if (movedIn) lines.push(`The house's records show the resident moved in on ${movedIn}.`);
  const prior = [...src.priorPayments]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(-LEDGER_PAYMENTS);
  if (prior.length > 0) {
    lines.push(
      "Earlier payments toward this resident's housing charges, each confirmed by our payment processor as completed without dispute or refund:",
    );
    for (const p of prior) lines.push(`- ${day(p.at)}: ${dollars(p.amountCents)}`);
  }
  lines.push(
    `The disputed payment of ${dollars(src.disputedAmountCents)}` +
      (src.disputedPaymentAt ? ` on ${day(src.disputedPaymentAt)}` : '') +
      " was toward this resident's housing charges.",
  );
  if (src.refundedCents > 0) {
    lines.push(`${dollars(src.refundedCents)} of this payment has already been refunded.`);
  }
  return lines.join('\n');
}

export function buildDisputeEvidence(src: EvidenceSources): Stripe.DisputeUpdateParams.Evidence {
  const first = text(src.guest?.firstName);
  const last = text(src.guest?.lastName);
  const name = [first, last].filter(Boolean).join(' ');
  const email = text(src.guest?.email);

  const evidence: Stripe.DisputeUpdateParams.Evidence = {
    product_description: 'Room rent for shared residential housing.',
    uncategorized_text: ledger(src),
  };
  if (name) evidence.customer_name = name;
  if (email) evidence.customer_email_address = email;
  if (src.disputedPaymentAt) evidence.service_date = day(src.disputedPaymentAt);
  for (const file of src.staffFiles) {
    const field = FILE_FIELD[file.kind];
    if (field && evidence[field] === undefined) evidence[field] = file.stripeFileId;
  }
  return evidence;
}
