import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../../navigation/safeAreaEdges';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {screenStyles} from './styles';

type Props = {
  groupName: string;
  amount: string;
  onChangeAmount: (text: string) => void;
  error: string | null;
  loading: boolean;
  canPay: boolean;
  onPay: () => void;
  onBack: () => void;
};

/** The one-time card donation form (Stripe payment sheet). */
export function CardPaymentForm(props: Props) {
  const {groupName, amount, error, loading} = props;
  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={screenStyles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={screenStyles.container}>
        <ScrollView contentContainerStyle={screenStyles.scrollContent}>
          <TouchableOpacity style={styles.backButton} onPress={props.onBack}>
            <Icon name="arrow-left" size={20} color="#2196F3" />
            <Text style={styles.backButtonText}>Back to options</Text>
          </TouchableOpacity>

          <View style={screenStyles.header}>
            <Icon name="credit-card" size={48} color="#2196F3" />
            <Text style={screenStyles.title}>Pay with Card</Text>
            <Text style={screenStyles.subtitle}>Donate to {groupName}</Text>
          </View>

          <View style={styles.formContainer}>
            <Text style={styles.label}>Donation Amount ($)</Text>
            <View style={styles.amountContainer}>
              <Text style={styles.currencySymbol}>$</Text>
              <TextInput
                style={styles.input}
                placeholder="10"
                value={amount}
                onChangeText={props.onChangeAmount}
                keyboardType="numeric"
                testID="donation-amount-input"
              />
              <Text style={styles.currencyCode}>USD</Text>
            </View>

            {error && <Text style={styles.errorText}>{error}</Text>}

            <TouchableOpacity
              style={[styles.stripeButton, loading && styles.disabledButton]}
              onPress={props.onPay}
              disabled={loading || !props.canPay}
              testID="stripe-payment-button">
              {loading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.stripeButtonText}>
                  Pay ${amount || '0'}
                </Text>
              )}
            </TouchableOpacity>

            <Text style={styles.infoText}>
              Secure payment processing powered by Stripe.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  backButtonText: {
    color: '#2196F3',
    fontSize: 16,
    marginLeft: 8,
  },
  formContainer: {
    paddingHorizontal: 4,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: '#424242',
    marginBottom: 8,
  },
  amountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 12,
    paddingHorizontal: 16,
    marginBottom: 24,
  },
  currencySymbol: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#757575',
    marginRight: 8,
  },
  input: {
    flex: 1,
    paddingVertical: 16,
    fontSize: 32,
    fontWeight: 'bold',
    color: '#212121',
  },
  currencyCode: {
    fontSize: 16,
    color: '#BDBDBD',
    marginLeft: 8,
  },
  stripeButton: {
    backgroundColor: '#2196F3',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 16,
  },
  stripeButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: 'bold',
  },
  disabledButton: {
    opacity: 0.7,
  },
  infoText: {
    fontSize: 12,
    color: '#9E9E9E',
    textAlign: 'center',
    lineHeight: 18,
  },
  errorText: {
    color: '#F44336',
    fontSize: 14,
    marginBottom: 16,
    textAlign: 'center',
  },
});
