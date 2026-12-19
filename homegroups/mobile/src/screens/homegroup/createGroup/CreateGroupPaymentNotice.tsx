import React from 'react';
import {StyleSheet, Text} from 'react-native';
import {formatAnnualPrice} from '../groupOverview/groupOverviewRules';
import {useGroupSubscriptionPrice} from '../groupOverview/useGroupSubscriptionPrice';

// Mirrors TRIAL_PERIOD_DAYS in functions/src/utils/stripe.ts, which
// createGroupWithSubscription applies to every new group.
const TRIAL_DAYS = 7;

/**
 * The create-group payment step's terms. createGroupWithSubscription charges
 * the group product's full default price for every user (no multi-group
 * discount), and the card is taken in the app, so this states the live price
 * when it has loaded and otherwise only the trial.
 */
const CreateGroupPaymentNotice: React.FC = () => {
  const {price} = useGroupSubscriptionPrice(true);
  const subscription = price
    ? `A subscription of ${formatAnnualPrice(
        price,
      )} is required to create a new group.`
    : 'A subscription is required to create a new group.';

  return (
    <Text
      style={styles.paymentDescription}
      testID="create-group-payment-notice">
      {`${subscription} Your first ${TRIAL_DAYS} days are free, but payment information is needed to activate the subscription.`}
    </Text>
  );
};

const styles = StyleSheet.create({
  paymentDescription: {
    fontSize: 14,
    color: '#757575',
    marginBottom: 16,
    textAlign: 'center',
  },
});

export default CreateGroupPaymentNotice;
