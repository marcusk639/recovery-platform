// What a house gives back when rent is refunded or lost to a dispute.
//
// Owner decision 2026-11-29: the house returns the rent plus Stripe's
// processing cost on it, and the platform gives up only its margin, so a
// refund or a lost dispute leaves the platform at zero. The margin is recorded
// on the charge at creation (metadata.platformMarginCents). A charge without a
// usable margin keeps the old rule, the house's net share, which never takes
// more from the house than before.

import {
  houseNetShare,
  houseShareOf,
  platformMarginOf,
  refundShareThrough,
} from '../../webhooks/houseShare';

// $1,000 card rent: fee 3680 = margin 750 + Stripe estimate 2900 + 30.
const charge = (metadata: Record<string, string> | null = { platformMarginCents: '750' }) => ({
  amount: 100000,
  application_fee_amount: 3680,
  metadata: metadata ?? {},
});

describe('platformMarginOf', () => {
  it('reads the margin recorded at charge time', () => {
    expect(platformMarginOf(charge())).toBe(750);
    expect(platformMarginOf(charge({ platformMarginCents: '0' }))).toBe(0);
  });

  it.each([
    ['absent', {}],
    ['empty', { platformMarginCents: '' }],
    ['not a number', { platformMarginCents: 'abc' }],
    ['negative', { platformMarginCents: '-5' }],
    ['fractional', { platformMarginCents: '7.5' }],
    ['larger than the fee', { platformMarginCents: '3681' }],
  ])('is null (legacy) when the margin is %s', (_label, metadata) => {
    expect(platformMarginOf(charge(metadata))).toBeNull();
  });

  it('is null when the charge carried no application fee', () => {
    expect(
      platformMarginOf({
        amount: 100000,
        application_fee_amount: null,
        metadata: { platformMarginCents: '0' },
      }),
    ).toBeNull();
  });
});

describe('houseShareOf', () => {
  it('is the amount less the margin on it (the house bears processing)', () => {
    expect(houseShareOf(100000, charge())).toBe(99250);
    // a tenth of the charge: 10000 - 75
    expect(houseShareOf(10000, charge())).toBe(9925);
  });

  it('is the whole amount when the margin was zero', () => {
    expect(houseShareOf(100000, charge({ platformMarginCents: '0' }))).toBe(100000);
  });

  it("falls back to the house's net share when no margin is recorded", () => {
    const legacy = charge(null);
    expect(houseShareOf(100000, legacy)).toBe(houseNetShare(100000, legacy));
    expect(houseShareOf(100000, legacy)).toBe(96320);
    expect(houseShareOf(12345, legacy)).toBe(houseNetShare(12345, legacy));
  });

  it('never takes more than the net share for an unusable margin', () => {
    const bad = charge({ platformMarginCents: '99999999' });
    expect(houseShareOf(100000, bad)).toBe(houseNetShare(100000, bad));
  });

  it('is zero for a zero or invalid amount', () => {
    expect(houseShareOf(0, charge())).toBe(0);
    expect(houseShareOf(-100, charge())).toBe(0);
    expect(houseShareOf(100, { ...charge(), amount: 0 })).toBe(0);
  });
});

describe('refundShareThrough', () => {
  it('is the share of everything refunded so far, so partial refunds sum exactly', () => {
    // $10 charge, 5c margin: ten $1 refunds of 99.5c each would round to $10.00
    // one by one, taking the margin from the house. Cumulatively they sum to 995.
    const small = {
      amount: 1000,
      application_fee_amount: 30,
      metadata: { platformMarginCents: '5' },
    };
    let reversed = 0;
    for (let i = 1; i <= 10; i++) {
      reversed += refundShareThrough(i * 100, small) - reversed;
    }
    expect(reversed).toBe(995);
    expect(refundShareThrough(1000, small)).toBe(995);
  });

  it('never exceeds the charge less the margin', () => {
    expect(refundShareThrough(100000, charge())).toBe(99250);
    expect(refundShareThrough(150000, charge())).toBe(99250);
  });
});
