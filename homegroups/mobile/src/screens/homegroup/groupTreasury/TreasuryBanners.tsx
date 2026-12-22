import React from 'react';
import {StyleSheet, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {onPress: () => void};

/** Shown to an admin or treasurer whose subscription has lapsed. */
export function SubscriptionExpiredBanner({onPress}: Props) {
  return (
    <TouchableOpacity
      style={styles.subscriptionExpiredBanner}
      onPress={onPress}
      testID="treasury-subscription-expired-banner">
      <Icon name="alert-circle-outline" size={16} color="#fff" />
      <Text style={styles.subscriptionExpiredText}>
        Subscription expired — tap to renew
      </Text>
    </TouchableOpacity>
  );
}

/** Shown to a member who is neither an admin nor a treasurer. */
export function AskAdminBanner({onPress}: Props) {
  return (
    <TouchableOpacity
      style={styles.askAdminBanner}
      onPress={onPress}
      testID="treasury-ask-admin-upgrade-button">
      <Icon name="star-circle-outline" size={18} color="#FFA000" />
      <Text style={styles.askAdminBannerText}>
        Want to manage treasury? Ask your admin to enable it.
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  askAdminBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8E1',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 4,
    borderLeftColor: '#FFA000',
    gap: 8,
  },
  askAdminBannerText: {
    flex: 1,
    fontSize: 13,
    color: '#5D4037',
    lineHeight: 18,
  },
  subscriptionExpiredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#D32F2F',
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 4,
    padding: 12,
    borderRadius: 8,
    gap: 8,
  },
  subscriptionExpiredText: {
    flex: 1,
    fontSize: 13,
    color: '#fff',
    fontWeight: '600',
  },
});
