// houseCostOfRefund: what a new refund will take from the house, by the same
// policy and running total the charge.refunded webhook reverses with
// (webhooks/houseShare.ts, transferReversals.ts). The refund screen shows it
// before the house confirms.
import { houseCostOfRefund } from '../../webhooks/houseShare';

// $1,000 by card: fee $36.80 = margin $7.50 + Stripe's cost $29.30 (RENT-060).
const CARD = {
  amount: 100000,
  application_fee_amount: 3680,
  metadata: { platformMarginCents: '750' },
};
// $500 by ACH: fee $6.00 = margin $2.00 + cost $4.00.
const ACH = {
  amount: 50000,
  application_fee_amount: 600,
  metadata: { platformMarginCents: '200' },
};

describe('houseCostOfRefund', () => {
  it('a full card refund costs the house the rent less only the margin (99250)', () => {
    expect(houseCostOfRefund(100000, CARD, 0)).toBe(99250);
  });

  it('a full ACH refund costs the house 49800', () => {
    expect(houseCostOfRefund(50000, ACH, 0)).toBe(49800);
  });

  it('follows the webhook running total, so partials sum to the share of their total', () => {
    expect(houseCostOfRefund(200, CARD, 0)).toBe(199);
    expect(houseCostOfRefund(200, CARD, 200)).toBe(198);
    expect(houseCostOfRefund(33333, CARD, 0) + houseCostOfRefund(66667, CARD, 33333)).toBe(99250);
  });

  it('a charge with no recorded margin keeps the earlier net-share rule', () => {
    const legacy = { amount: 100000, application_fee_amount: 3680, metadata: {} };
    expect(houseCostOfRefund(100000, legacy, 0)).toBe(96320);
  });

  it('is zero for a non-positive amount', () => {
    expect(houseCostOfRefund(0, CARD, 0)).toBe(0);
    expect(houseCostOfRefund(-5, CARD, 0)).toBe(0);
  });
});
