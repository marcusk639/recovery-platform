import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {PaymentLinks} from '../../../types';
import type {PaymentMethod} from '../groupOverview/groupOverviewRules';
import {enabledPaymentMethods} from '../groupOverview/groupOverviewRules';
import {AmountChips} from './AmountChips';
import {LINK_METHODS} from './groupDonationRules';

type Props = {
  paymentLinks: PaymentLinks | undefined;
  amount: number;
  onSelectAmount: (amount: number) => void;
  onOpen: (method: PaymentMethod, handle: string | undefined) => void;
};

/** The amount chips and a button for each payment link the group set up. */
export function PaymentLinkOptions({paymentLinks, amount, ...props}: Props) {
  return (
    <View style={styles.paymentLinksContainer}>
      <Text style={styles.sectionTitle}>Select amount</Text>
      <AmountChips selected={amount} onSelect={props.onSelectAmount} />

      <Text style={[styles.sectionTitle, styles.methodsTitle]}>
        Choose how to donate
      </Text>

      {enabledPaymentMethods(paymentLinks).map(method => {
        const handle = paymentLinks?.[method.key];
        const display = LINK_METHODS[method.key];
        return (
          <TouchableOpacity
            key={method.key}
            style={[styles.paymentButton, {backgroundColor: method.color}]}
            onPress={() => props.onOpen(method, handle)}
            testID={display.testID}>
            <View style={styles.paymentButtonIcon}>
              <Text style={styles.paymentButtonIconText}>{display.icon}</Text>
            </View>
            <View style={styles.paymentButtonContent}>
              <Text style={styles.paymentButtonTitle}>
                {display.title(amount)}
              </Text>
              <Text style={styles.paymentButtonSubtitle}>
                {display.subtitle(handle ?? '')}
              </Text>
            </View>
            <Icon name="chevron-right" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#757575',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 16,
    textAlign: 'center',
  },
  methodsTitle: {
    marginTop: 20,
  },
  paymentLinksContainer: {
    marginBottom: 24,
  },
  paymentButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  paymentButtonIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 14,
  },
  paymentButtonIconText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: 'bold',
  },
  paymentButtonContent: {
    flex: 1,
  },
  paymentButtonTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 2,
  },
  paymentButtonSubtitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 14,
  },
});
