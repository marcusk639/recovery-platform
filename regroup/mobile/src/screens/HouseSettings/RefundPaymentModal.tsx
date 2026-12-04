import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RatsKeyboardAvoidingView, RatsKeyboardToolbar } from '../../components/rats-keyboard';
import { RatsText } from '../../components/rats-text';
import RatsButton from '../../components/rats-button/rats-button';
import { logException } from '../../util/logging';
import { asCents, formatCents, parseDollarsField } from '../../util/money';
import { paymentKeys } from '../../state/queries/paymentQueries';
import type { RentPayment } from '../../services/payments';
import {
  isDefinitiveRefusal,
  previewRentRefund,
  refundErrorMessage,
  refundRentPayment,
  refundRequestIdFor,
  settleRefundRequest,
  type RefundPreview,
  type RefundResult,
} from '../../services/rentRefunds';
import { color, fontSize, normalize } from '../../styles/theme';

interface Props {
  payment: RentPayment;
  residentName: string;
  houseId: string;
  onClose: () => void;
}

const money = (cents: number) => formatCents(asCents(cents));

/** What the user is told once the server answered. */
export function refundOutcome(result: RefundResult, residentName: string): [string, string] {
  const amount = money(result.amountCents);
  if (result.refundStatus === 'failed' || result.refundStatus === 'canceled') {
    return ['Refund not made', `Stripe couldn't refund this ${amount}. Contact Regroup support.`];
  }
  if (result.replayed) {
    return ['Already refunded', `This ${amount} refund to ${residentName} was already made.`];
  }
  return ['Refund sent', `${amount} is on its way back to ${residentName}.`];
}

/**
 * Refund a rent payment, whole or in part (owners and managers; the
 * refundRentPayment callable checks again). Two steps: the amount, then a
 * confirm that says what comes out of the house's balance, as the server
 * computes it. A refund the server didn't answer for sure keeps its request
 * id (refundRequestIdFor), so trying it again, even after closing the modal,
 * never refunds twice. Rendered with key={payment.id}.
 */
const RefundPaymentModal: React.FC<Props> = ({ payment, residentName, houseId, onClose }) => {
  const queryClient = useQueryClient();
  const [partial, setPartial] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<RefundPreview | null>(null);

  const full = useQuery({
    queryKey: ['rentRefund', 'preview', payment.id],
    queryFn: () => previewRentRefund(payment.id),
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const priced = useMutation({
    mutationFn: (cents: number) => previewRentRefund(payment.id, cents),
  });
  const refund = useMutation({
    mutationFn: (params: Parameters<typeof refundRentPayment>[0]) => refundRentPayment(params),
  });

  const refundable = full.data?.refundableCents ?? 0;

  const handleContinue = () => {
    if (!full.data) return;
    if (!partial) {
      setConfirm(full.data);
      return;
    }
    const parsed = parseDollarsField(amountText);
    if (!parsed.ok || parsed.cents <= 0) {
      setAmountError('Enter the amount in dollars, like 150 or 1,500.00.');
      return;
    }
    if (parsed.cents > refundable) {
      setAmountError(`At most ${money(refundable)} can be refunded.`);
      return;
    }
    setAmountError(null);
    priced.mutate(parsed.cents, {
      onSuccess: setConfirm,
      onError: (err) => {
        logException(err);
        setAmountError(refundErrorMessage(err));
      },
    });
  };

  const handleRefund = () => {
    if (!confirm || refund.isPending) return;
    const amountCents = confirm.amountCents;
    refund.mutate(
      {
        paymentId: payment.id,
        amountCents,
        requestId: refundRequestIdFor(payment.id, amountCents),
        reason: 'requested_by_customer',
      },
      {
        onSuccess: (result) => {
          settleRefundRequest(payment.id, amountCents);
          queryClient.invalidateQueries({ queryKey: paymentKeys.housePayments(houseId) });
          queryClient.invalidateQueries({ queryKey: paymentKeys.guestBalances(houseId) });
          queryClient.invalidateQueries({ queryKey: paymentKeys.history(payment.guestId) });
          const [title, message] = refundOutcome(result, residentName);
          Alert.alert(title, message);
          onClose();
        },
        onError: (err) => {
          logException(err);
          if (isDefinitiveRefusal(err)) settleRefundRequest(payment.id, amountCents);
          // What is left to refund may have changed; Back shows it fresh.
          full.refetch();
        },
      },
    );
  };

  const body = (() => {
    if (full.isLoading) {
      return <ActivityIndicator testID="refund-loading" color={color.baby_blue} />;
    }
    if (full.error || !full.data) {
      return (
        <View testID="refund-error">
          <RatsText translate={false} text={refundErrorMessage(full.error)} style={styles.error} />
        </View>
      );
    }
    if (confirm) {
      return (
        <>
          <RatsText
            translate={false}
            testID="refund-confirm-text"
            text={
              `Refund ${money(confirm.amountCents)} to ${residentName}? ` +
              `${money(confirm.houseCostCents)} comes out of the house's balance: the refund, ` +
              "less Regroup's fee, plus Stripe's processing cost, which Stripe doesn't return. " +
              `${money(confirm.amountCents)} goes back on ${residentName}'s rent balance.`
            }
            style={styles.text}
          />
          {refund.error ? (
            <View testID="refund-error">
              <RatsText
                translate={false}
                text={refundErrorMessage(refund.error)}
                style={styles.error}
              />
            </View>
          ) : null}
          <RatsButton
            testID="refund-confirm"
            title={refund.isPending ? 'Refunding…' : `Refund ${money(confirm.amountCents)}`}
            onPress={handleRefund}
            disabled={refund.isPending}
            containerStyle={styles.button}
          />
          <RatsButton
            title="Back"
            light
            disabled={refund.isPending}
            onPress={() => {
              refund.reset();
              setConfirm(null);
            }}
            containerStyle={styles.button}
          />
        </>
      );
    }
    return (
      <>
        <RatsText
          translate={false}
          text={`${money(refundable)} of this payment can be refunded.`}
          style={styles.text}
        />
        <View style={styles.pillRow}>
          {([false, true] as const).map((isPartial) => (
            <TouchableOpacity
              key={String(isPartial)}
              testID={isPartial ? 'refund-partial-pill' : 'refund-full-pill'}
              onPress={() => setPartial(isPartial)}
              style={[styles.pill, partial === isPartial && styles.pillActive]}
            >
              <RatsText
                translate={false}
                text={isPartial ? 'Part of it' : `All ${money(refundable)}`}
                style={{ color: partial === isPartial ? color.white : color.dark_grey }}
              />
            </TouchableOpacity>
          ))}
        </View>
        {partial ? (
          <TextInput
            testID="refund-amount-input"
            placeholder="Amount ($)"
            keyboardType="decimal-pad"
            value={amountText}
            onChangeText={(text) => {
              setAmountText(text);
              setAmountError(null);
            }}
            style={styles.input}
          />
        ) : null}
        {amountError ? (
          <View testID="refund-amount-error">
            <RatsText translate={false} text={amountError} style={styles.error} />
          </View>
        ) : null}
        <RatsButton
          testID="refund-continue"
          title="Continue"
          onPress={handleContinue}
          disabled={priced.isPending}
          containerStyle={styles.button}
        />
      </>
    );
  })();

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <RatsKeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          testID="refund-modal"
          contentContainerStyle={{ padding: normalize(16) }}
          keyboardShouldPersistTaps="handled"
        >
          <RatsText translate={false} text="Refund Payment" style={styles.title} />
          {body}
          <RatsButton
            testID="refund-cancel"
            title="Cancel"
            light
            disabled={refund.isPending}
            onPress={onClose}
            containerStyle={styles.button}
          />
        </ScrollView>
      </RatsKeyboardAvoidingView>
      <RatsKeyboardToolbar />
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  title: { fontSize: fontSize.large, marginBottom: normalize(16) },
  text: { fontSize: fontSize.regular, color: color.black, marginBottom: normalize(12) },
  error: { color: color.red, fontSize: fontSize.small, marginBottom: normalize(8) },
  button: { marginTop: normalize(8) },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: normalize(8) },
  pill: {
    paddingHorizontal: normalize(12),
    paddingVertical: normalize(6),
    borderRadius: normalize(16),
    marginRight: normalize(8),
    borderWidth: 1,
    borderColor: color.medium_grey,
    backgroundColor: color.white,
  },
  pillActive: { backgroundColor: color.baby_blue, borderColor: color.baby_blue },
  input: {
    borderWidth: 1,
    borderColor: color.medium_grey,
    borderRadius: normalize(4),
    padding: normalize(10),
    fontSize: fontSize.regular,
    color: color.black,
    marginBottom: normalize(8),
  },
});

export default RefundPaymentModal;
