// buildDisputeEvidence: the evidence Regroup stages and submits for a rent
// dispute, built from the rent ledger only (privacy in evidencePrivacy.test.ts).
import { buildDisputeEvidence, type EvidenceSources } from '../../disputes/evidenceMapper';

const base = (extra: Partial<EvidenceSources> = {}): EvidenceSources => ({
  disputedAmountCents: 80000,
  disputedPaymentAt: new Date('2026-11-01T15:00:00Z'),
  guest: {
    firstName: 'Jordan',
    lastName: 'Rivera',
    email: 'jordan@example.com',
    moveInDate: '2026-03-01',
  },
  priorPayments: [
    { at: new Date('2026-09-01T15:00:00Z'), amountCents: 80000 },
    { at: new Date('2026-10-01T15:00:00Z'), amountCents: 80000 },
  ],
  refundedCents: 0,
  staffFiles: [],
  ...extra,
});

describe('buildDisputeEvidence', () => {
  it('names the resident and their email, and dates the service', () => {
    const e = buildDisputeEvidence(base());
    expect(e.customer_name).toBe('Jordan Rivera');
    expect(e.customer_email_address).toBe('jordan@example.com');
    expect(e.service_date).toBe('2026-11-01');
    expect(e.product_description).toBe('Room rent for shared residential housing.');
  });

  it('writes the rent ledger: move-in, earlier payments oldest first, the disputed one', () => {
    const text = buildDisputeEvidence(base()).uncategorized_text ?? '';
    expect(text).toContain("house's records show the resident moved in on 2026-03-01");
    expect(text).toContain('Earlier payments toward this resident');
    expect(text.indexOf('2026-09-01: $800.00')).toBeLessThan(text.indexOf('2026-10-01: $800.00'));
    expect(text).toContain('$800.00 on 2026-11-01');
    expect(text).toContain('without dispute or refund');
    // Nothing the ledger can't vouch for: rent may be weekly, a payment may
    // include house fees, and a receipt email may not have gone out.
    expect(text).not.toMatch(/monthly|receipt/i);
  });

  it('never says who paid: staff can take a payment for a resident, and any card can pay', () => {
    const text = buildDisputeEvidence(base()).uncategorized_text ?? '';
    expect(text).not.toMatch(/payer|own account|from the resident/i);
    expect(text).toContain("$800.00 on 2026-11-01 was toward this resident's housing charges");
  });

  it('says what was already refunded', () => {
    const text = buildDisputeEvidence(base({ refundedCents: 20000 })).uncategorized_text ?? '';
    expect(text).toContain('$200.00 of this payment has already been refunded');
  });

  it('leaves out what it does not know rather than guessing', () => {
    const e = buildDisputeEvidence(
      base({ guest: null, disputedPaymentAt: null, priorPayments: [] }),
    );
    expect(e.customer_name).toBeUndefined();
    expect(e.customer_email_address).toBeUndefined();
    expect(e.service_date).toBeUndefined();
    expect(e.uncategorized_text).not.toContain('moved in');
    expect(e.uncategorized_text).not.toContain('Earlier payments');
  });

  it('ignores resident fields of the wrong type', () => {
    const e = buildDisputeEvidence(
      base({ guest: { firstName: 42, lastName: ['x'], email: { a: 1 }, moveInDate: 7 } }),
    );
    expect(e.customer_name).toBeUndefined();
    expect(e.customer_email_address).toBeUndefined();
  });

  it('lists at most the 12 most recent earlier payments', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      at: new Date(Date.UTC(2025, i, 1)),
      amountCents: 1000 + i,
    }));
    const text = buildDisputeEvidence(base({ priorPayments: many })).uncategorized_text ?? '';
    // No total: only the payments listed are ones Stripe confirmed.
    expect(text).not.toMatch(/\d+ earlier/);
    expect(text).not.toContain('2025-01-01');
    expect(text).toContain('2026-08-01');
  });

  it('puts each staff-attached file in the field for its kind, first of a kind only', () => {
    const e = buildDisputeEvidence(
      base({
        staffFiles: [
          { kind: 'lease', stripeFileId: 'file_lease' },
          { kind: 'communication', stripeFileId: 'file_msgs' },
          { kind: 'other', stripeFileId: 'file_other' },
          { kind: 'lease', stripeFileId: 'file_lease_2' },
        ],
      }),
    );
    expect(e.service_documentation).toBe('file_lease');
    expect(e.customer_communication).toBe('file_msgs');
    expect(e.uncategorized_file).toBe('file_other');
  });
});
