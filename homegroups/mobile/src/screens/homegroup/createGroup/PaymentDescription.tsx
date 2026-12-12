import React from 'react';
import {StyleSheet, Text} from 'react-native';
import {useIsMultiGroupUser} from './useIsMultiGroupUser';

/**
 * The payment step's terms, moved unchanged from CreateGroupScreen. #387
 * replaces this file and useIsMultiGroupUser with CreateGroupPaymentNotice.
 */
const PaymentDescription: React.FC = () => {
  const isMultiGroupUser = useIsMultiGroupUser();
  return isMultiGroupUser ? (
    <>
      <Text style={styles.paymentDescription}>
        Multi-group discount applied! As an existing group admin, your
        additional group is just{' '}
        <Text style={styles.discountPriceText}>$8/year</Text> instead of
        $12/year.
      </Text>
      <Text style={styles.paymentDescription}>
        Your first 90 days are free. A payment method is needed to activate
        after the trial.
      </Text>
    </>
  ) : (
    <Text style={styles.paymentDescription}>
      A subscription is required to create a new group. Your first 7 days are
      free, but payment information is needed to activate the subscription.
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
  discountPriceText: {
    fontWeight: '700',
    color: '#4CAF50',
  },
});

export default PaymentDescription;
