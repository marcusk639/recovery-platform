import {formatUsd, upgradePriceUsd} from '../upgradePricing';

const annual = (unitAmount: number, currency = 'usd') => ({
  unitAmount,
  currency,
});

describe('upgradePriceUsd', () => {
  it('shows no amount until the live price has loaded', () => {
    expect(upgradePriceUsd(null)).toBeNull();
  });

  it('shows the live full price the checkout charges, in dollars', () => {
    expect(upgradePriceUsd(annual(2400))).toBe(24);
    expect(upgradePriceUsd(annual(1250))).toBe(12.5);
  });

  it('shows no dollar amount for a price in another currency', () => {
    expect(upgradePriceUsd(annual(2000, 'eur'))).toBeNull();
  });
});

describe('formatUsd', () => {
  it('prints whole dollars without cents and others with two decimals', () => {
    expect(formatUsd(24)).toBe('$24');
    expect(formatUsd(12.5)).toBe('$12.50');
  });
});
