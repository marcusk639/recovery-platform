import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {
  showDivider: boolean;
  onPress: () => void;
};

/** "Pay with Credit Card", shown when the group has Stripe Connect. */
export function CardOption({showDivider, onPress}: Props) {
  return (
    <View style={styles.stripeOptionContainer}>
      {showDivider && (
        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <Text style={styles.dividerText}>or</Text>
          <View style={styles.dividerLine} />
        </View>
      )}

      <TouchableOpacity
        style={styles.stripeOptionButton}
        onPress={onPress}
        testID="stripe-option-button">
        <Icon name="credit-card-outline" size={24} color="#2196F3" />
        <Text style={styles.stripeOptionText}>Pay with Credit Card</Text>
        <Icon name="chevron-right" size={20} color="#9E9E9E" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  stripeOptionContainer: {
    marginBottom: 24,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#E0E0E0',
  },
  dividerText: {
    paddingHorizontal: 16,
    color: '#9E9E9E',
    fontSize: 14,
  },
  stripeOptionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  stripeOptionText: {
    flex: 1,
    fontSize: 16,
    color: '#212121',
    marginLeft: 12,
  },
});
