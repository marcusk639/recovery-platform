import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {HomeGroup} from '../../../types';
import {enabledPaymentMethods} from './groupOverviewRules';
import {shared} from './styles';

type Props = {
  group: HomeGroup;
  stripeLoading: boolean;
  onEditPaymentLinks: () => void;
  onOpenStripeGuide: () => void;
};

/**
 * Admin donation setup: payment-link status when links exist, otherwise the
 * Stripe settings button for a connected account, otherwise a setup button.
 */
export function DonationsSetup(props: Props) {
  const {group, stripeLoading, onEditPaymentLinks, onOpenStripeGuide} = props;
  const methods = enabledPaymentMethods(group.paymentLinks);

  if (methods.length > 0) {
    return (
      <View style={styles.status}>
        <View style={styles.statusHeader}>
          <Icon name="check-circle" size={20} color="#4CAF50" />
          <Text style={styles.statusText}>Donations Enabled</Text>
        </View>
        <View style={styles.badges}>
          {methods.map(method => (
            <View
              key={method.key}
              style={[styles.badge, {backgroundColor: method.color}]}>
              <Text style={styles.badgeText}>{method.label}</Text>
            </View>
          ))}
        </View>
        <TouchableOpacity
          style={styles.editLinks}
          onPress={onEditPaymentLinks}
          testID="edit-payment-links-button">
          <Text style={styles.editLinksText}>Edit Payment Links</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (group.stripeConnectAccountId) {
    return (
      <TouchableOpacity
        style={shared.adminButton}
        onPress={onOpenStripeGuide}
        disabled={stripeLoading}
        testID="group-admin-stripe-setup-button">
        {stripeLoading ? (
          <ActivityIndicator size="small" color="#2196F3" />
        ) : (
          <Text style={shared.adminButtonText}>Update Stripe Settings</Text>
        )}
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      style={[shared.adminButton, styles.setupButton]}
      onPress={onEditPaymentLinks}
      testID="setup-donations-button">
      <Icon name="hand-heart" size={18} color="#FFFFFF" style={styles.icon} />
      <Text style={styles.setupButtonText}>Set Up Donations</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  status: {
    backgroundColor: '#E8F5E9',
    borderRadius: 8,
    padding: 12,
    marginTop: 8,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#2E7D32',
    marginLeft: 8,
  },
  badges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 8,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '500',
  },
  editLinks: {
    marginTop: 4,
  },
  editLinksText: {
    color: '#2196F3',
    fontSize: 14,
    fontWeight: '500',
  },
  setupButton: {
    backgroundColor: '#2196F3',
    marginTop: 8,
  },
  setupButtonText: {
    color: '#FFFFFF',
  },
  icon: {
    marginRight: 8,
  },
});
