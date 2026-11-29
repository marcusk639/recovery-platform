// The rent fee split into its two parts (owner decision 2026-11-29): a refund
// or a lost dispute gives the house back the platform MARGIN only, so the house
// bears Stripe's processing cost on that part and the platform comes out at
// zero. That needs the margin recorded per charge, at charge time.
jest.mock('../../config', () => ({
  RENT_FEE: {
    achFlatCents: 200,
    achRate: 0,
    achCapCents: 300,
    cardPlatformRate: 0.0075,
    stripeCardRate: 0.029,
    stripeCardFixedCents: 30,
    stripeAchRate: 0.008,
    stripeAchCapCents: 500,
  },
}));

import { computeApplicationFee, computeRentFee, RentFeeConfig } from '../rentFee';

const DEFAULT_FEES: RentFeeConfig = {
  achFlatCents: 200,
  achRate: 0,
  achCapCents: 300,
  cardPlatformRate: 0.0075,
  stripeCardRate: 0.029,
  stripeCardFixedCents: 30,
  stripeAchRate: 0.008,
  stripeAchCapCents: 500,
};

describe('computeRentFee', () => {
  it('card: total is margin plus Stripe cost, and the margin is reported on its own', () => {
    // margin 0.75% of 15000 = 112.5 -> 113; Stripe 435 + 30
    expect(computeRentFee({ amountCents: 15000, paymentMethodType: 'card' }, DEFAULT_FEES)).toEqual(
      { totalCents: 578, marginCents: 113 },
    );
  });

  it('ach: flat margin, Stripe cost capped', () => {
    expect(
      computeRentFee({ amountCents: 100000, paymentMethodType: 'us_bank_account' }, DEFAULT_FEES),
    ).toEqual({ totalCents: 700, marginCents: 200 });
  });

  it('ach rate model: the margin is the capped percentage', () => {
    const fees = { ...DEFAULT_FEES, achRate: 0.005 };
    // 0.5% of 100000 = 500, capped at 300; Stripe 0.8% = 800, capped at 500
    expect(computeRentFee({ amountCents: 100000, paymentMethodType: 'ach' }, fees)).toEqual({
      totalCents: 800,
      marginCents: 300,
    });
  });

  it('never reports a margin larger than the fee when the rent caps the fee', () => {
    // ACH $1.00: margin 200 + Stripe 1 = 201 > 100, so the fee is the rent.
    expect(computeRentFee({ amountCents: 100, paymentMethodType: 'ach' }, DEFAULT_FEES)).toEqual({
      totalCents: 100,
      marginCents: 100,
    });
  });

  it('is zero for a zero or invalid amount', () => {
    for (const amountCents of [0, -500, Number.NaN]) {
      expect(computeRentFee({ amountCents, paymentMethodType: 'card' }, DEFAULT_FEES)).toEqual({
        totalCents: 0,
        marginCents: 0,
      });
    }
  });

  it('treats an unusable margin config as zero margin, as the total does', () => {
    const fees = { ...DEFAULT_FEES, cardPlatformRate: -1 };
    expect(computeRentFee({ amountCents: 15000, paymentMethodType: 'card' }, fees)).toEqual({
      totalCents: 465,
      marginCents: 0,
    });
  });

  it.each([
    [15000, 'card'],
    [15000, 'us_bank_account'],
    [90000, 'ach'],
    [100, 'ach'],
    [1, 'card'],
    [123457, 'card'],
  ] as const)('total matches computeApplicationFee (%i, %s)', (amountCents, paymentMethodType) => {
    const fee = computeRentFee({ amountCents, paymentMethodType }, DEFAULT_FEES);
    expect(fee.totalCents).toBe(
      computeApplicationFee({ amountCents, paymentMethodType }, DEFAULT_FEES),
    );
    expect(Number.isInteger(fee.marginCents)).toBe(true);
    expect(fee.marginCents).toBeGreaterThanOrEqual(0);
    expect(fee.marginCents).toBeLessThanOrEqual(fee.totalCents);
  });
});
