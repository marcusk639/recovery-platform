import {
  formatUsd,
  upgradePriceView,
  MultiGroupPricingResult,
} from '../upgradePricing';

const pricing = (
  overrides: Partial<MultiGroupPricingResult> = {},
): MultiGroupPricingResult => ({
  fullPriceUsd: 24,
  additionalPriceUsd: 8,
  existingActiveGroupCount: 0,
  isFirstGroup: true,
  recommendedPriceUsd: 24,
  additionalPriceId: null,
  ...overrides,
});

describe('upgradePriceView', () => {
  it('shows no amount until the live price has loaded', () => {
    expect(upgradePriceView(null)).toEqual({
      amountUsd: null,
      isMultiGroup: false,
    });
  });

  it('shows the live full price for a first group, not a constant', () => {
    expect(upgradePriceView(pricing())).toEqual({
      amountUsd: 24,
      isMultiGroup: false,
    });
  });

  it('shows the additional-group price for an existing admin', () => {
    expect(
      upgradePriceView(
        pricing({isFirstGroup: false, existingActiveGroupCount: 1}),
      ),
    ).toEqual({amountUsd: 8, isMultiGroup: true});
  });
});

describe('formatUsd', () => {
  it('prints whole dollars without cents and others with two decimals', () => {
    expect(formatUsd(24)).toBe('$24');
    expect(formatUsd(12.5)).toBe('$12.50');
  });
});
