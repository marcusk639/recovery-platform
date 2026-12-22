import React, {useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {useRoute} from '@react-navigation/native';
import type {RouteProp} from '@react-navigation/native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useSelector} from 'react-redux';
import type {GroupStackParamList} from '../../types/navigation';
import {selectUserData} from '../../store/slices/authSlice';
import {selectGroupById} from '../../store/slices/groupsSlice';
import {useAppSelector} from '../../store';
import {enabledPaymentMethods} from './groupOverview/groupOverviewRules';
import {DEFAULT_LINK_AMOUNT} from './groupDonation/groupDonationRules';
import {useDonationSuccess} from './groupDonation/useDonationSuccess';
import {useExternalDonationConfirmation} from './groupDonation/useExternalDonationConfirmation';
import {usePaymentAppReturn} from './groupDonation/usePaymentAppReturn';
import {usePaymentLinkLauncher} from './groupDonation/usePaymentLinkLauncher';
import {useCardDonation} from './groupDonation/useCardDonation';
import {SuccessView} from './groupDonation/SuccessView';
import {CardPaymentForm} from './groupDonation/CardPaymentForm';
import {PaymentLinkOptions} from './groupDonation/PaymentLinkOptions';
import {CardOption} from './groupDonation/CardOption';
import {ConfirmDonationModal} from './groupDonation/ConfirmDonationModal';
import {screenStyles} from './groupDonation/styles';

type ScreenRouteProp = RouteProp<GroupStackParamList, 'GroupDonation'>;

/**
 * Members donate to their group: through the group's payment links (Venmo,
 * Cash App, PayPal, Zelle), then self-report the amount for the treasury, or
 * by card through the group's Stripe Connect account.
 */
const GroupDonationScreen: React.FC = () => {
  const {groupId, groupName} = useRoute<ScreenRouteProp>().params;
  const group = useAppSelector(state => selectGroupById(state, groupId));
  const customerId = useSelector(selectUserData)?.customerId;

  const [linkAmount, setLinkAmount] = useState(DEFAULT_LINK_AMOUNT);
  const [showCardForm, setShowCardForm] = useState(false);
  const {successAmount, finish} = useDonationSuccess();
  const confirmation = useExternalDonationConfirmation(groupId, finish);
  const markPaymentAppOpened = usePaymentAppReturn(confirmation.show);
  const openPaymentLink = usePaymentLinkLauncher({
    groupName,
    amount: linkAmount,
    confirmation,
    markPaymentAppOpened,
  });
  const card = useCardDonation({groupId, customerId, onSuccess: finish});

  const paymentLinks = group?.paymentLinks;
  const hasPaymentLinks = enabledPaymentMethods(paymentLinks).length > 0;
  const hasStripe = !!group?.stripeConnectAccountId;

  if (successAmount !== null) {
    return <SuccessView amount={successAmount} />;
  }

  if (showCardForm && hasStripe) {
    return (
      <CardPaymentForm
        groupName={groupName}
        amount={card.amount}
        onChangeAmount={card.changeAmount}
        error={card.error}
        loading={card.loading}
        canPay={card.canPay}
        onPay={card.pay}
        onBack={() => setShowCardForm(false)}
      />
    );
  }

  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={screenStyles.safeArea}>
      <ScrollView contentContainerStyle={screenStyles.scrollContent}>
        <View style={screenStyles.header}>
          <Text style={styles.headerEmoji}>💝</Text>
          <Text style={screenStyles.title}>Donate to {groupName}</Text>
          <Text style={screenStyles.subtitle}>Support the 7th Tradition</Text>
        </View>

        {hasPaymentLinks && (
          <PaymentLinkOptions
            paymentLinks={paymentLinks}
            amount={linkAmount}
            onSelectAmount={setLinkAmount}
            onOpen={openPaymentLink}
          />
        )}

        {hasStripe && (
          <CardOption
            showDivider={hasPaymentLinks}
            onPress={() => setShowCardForm(true)}
          />
        )}

        <View style={styles.footer}>
          <Icon name="shield-check-outline" size={16} color="#9E9E9E" />
          <Text style={styles.footerText}>
            Your contribution helps cover group expenses like rent and
            literature.
          </Text>
        </View>
      </ScrollView>

      <ConfirmDonationModal groupName={groupName} confirmation={confirmation} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  headerEmoji: {
    fontSize: 56,
    marginBottom: 12,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 16,
    marginTop: 'auto',
    paddingTop: 24,
  },
  footerText: {
    flex: 1,
    fontSize: 12,
    color: '#9E9E9E',
    marginLeft: 8,
    lineHeight: 18,
  },
});

export default GroupDonationScreen;
