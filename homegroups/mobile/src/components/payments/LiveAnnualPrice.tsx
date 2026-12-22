import React from 'react';
import {Text} from 'react-native';
import type {StyleProp, TextStyle} from 'react-native';
import {useGroupSubscriptionPrice} from '../../screens/homegroup/groupOverview/useGroupSubscriptionPrice';
import {
  formatUsd,
  upgradePriceUsd,
} from '../../screens/subscription/upgradePricing';

export const PRICE_LOADING = 'Loading price…';
export const PRICE_SHOWN_BEFORE_PAYING = 'Price shown before you pay';

interface LiveAnnualPriceProps {
  /** Fetch only when true: the price callable needs a signed-in user. */
  enabled: boolean;
  priceStyle: StyleProp<TextStyle>;
  unitStyle: StyleProp<TextStyle>;
}

/**
 * The group's annual price as "$24" + "/year", from the live Stripe default
 * price that checkout charges. Shows no amount while it loads, when it cannot
 * be loaded, or before it may be fetched; every payment path shows the price
 * before charging.
 */
const LiveAnnualPrice: React.FC<LiveAnnualPriceProps> = ({
  enabled,
  priceStyle,
  unitStyle,
}) => {
  const {price, loading} = useGroupSubscriptionPrice(enabled);
  const amount = upgradePriceUsd(price);

  if (amount === null) {
    return (
      <Text style={unitStyle}>
        {loading ? PRICE_LOADING : PRICE_SHOWN_BEFORE_PAYING}
      </Text>
    );
  }
  return (
    <>
      <Text style={priceStyle}>{formatUsd(amount)}</Text>
      <Text style={unitStyle}>/year</Text>
    </>
  );
};

export default LiveAnnualPrice;
