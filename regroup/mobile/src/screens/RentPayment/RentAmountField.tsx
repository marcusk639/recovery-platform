/**
 * The amount to pay on RentPaymentScreen (owner follow-up 2026-12-17). It
 * starts at the full balance due; the resident may lower it. The screen
 * checks the text (paymentAmount.ts) and passes the inline error, if any.
 */
import React from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { RatsText } from '../../components/rats-text';
import { CARD_STYLE, color, fontFamily, fontSize, normalize } from '../../styles/theme';

interface Props {
  value: string;
  onChangeText: (text: string) => void;
  error: string | null;
  editable: boolean;
}

const RentAmountField: React.FC<Props> = ({ value, onChangeText, error, editable }) => (
  <View style={[CARD_STYLE, styles.card]} testID="payment-amount-section">
    <RatsText translate={false} text="Amount to pay" style={styles.label} />
    <TextInput
      testID="payment-amount-input"
      accessibilityLabel="Amount to pay, in dollars"
      style={[styles.input, error ? styles.inputError : null]}
      keyboardType="decimal-pad"
      placeholder="0.00"
      placeholderTextColor={color.grey}
      value={value}
      onChangeText={onChangeText}
      editable={editable}
      returnKeyType="done"
    />
    {error ? (
      <RatsText translate={false} text={error} style={styles.error} testID="payment-amount-error" />
    ) : null}
  </View>
);

const styles = StyleSheet.create({
  card: {
    marginBottom: normalize(10),
    borderRadius: 8,
  },
  label: {
    fontSize: fontSize.medium,
    fontFamily: fontFamily.bold,
    color: color.black,
    marginBottom: normalize(6),
  },
  input: {
    borderWidth: 1,
    borderColor: color.grey,
    borderRadius: 6,
    paddingHorizontal: normalize(10),
    paddingVertical: normalize(8),
    fontSize: fontSize.medium,
    color: color.black,
  },
  inputError: {
    borderColor: color.red,
  },
  error: {
    marginTop: normalize(4),
    fontSize: fontSize.small,
    color: color.red,
  },
});

export default RentAmountField;
