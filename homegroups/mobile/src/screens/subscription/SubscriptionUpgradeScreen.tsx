import React, {useState, useEffect} from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {getAnalytics, logEvent} from '@react-native-firebase/analytics';
import {GroupStackParamList} from '../../types/navigation';
import SubscriptionWebView from '../../components/payments/SubscriptionWebView';
import {useAppSelector} from '../../store';
import {selectUser} from '../../store/slices/authSlice';
import {useGroupSubscriptionPrice} from '../homegroup/groupOverview/useGroupSubscriptionPrice';
import {
  PRICE_ON_PAYMENT_PAGE,
  formatUsd,
  upgradePriceUsd,
} from './upgradePricing';

type ScreenRouteProp = RouteProp<GroupStackParamList, 'SubscriptionUpgrade'>;
type ScreenNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'SubscriptionUpgrade'
>;

const FEATURES = [
  {icon: 'cash-register', text: 'Treasury Management'},
  {icon: 'bullhorn', text: 'Announcements with Push Notifications'},
  {icon: 'calendar-clock', text: 'Meeting Management'},
  {icon: 'account-group', text: 'Member Directory'},
  {icon: 'badge-account', text: 'Service Positions'},
  {icon: 'chart-line', text: 'Admin Dashboard'},
];

const SubscriptionUpgradeScreen: React.FC = () => {
  const route = useRoute<ScreenRouteProp>();
  const navigation = useNavigation<ScreenNavigationProp>();
  const {groupId, groupName} = route.params;
  const currentUser = useAppSelector(selectUser);

  const [loading, setLoading] = useState(false);
  const [checkoutVisible, setCheckoutVisible] = useState(false);
  const {price, loading: pricingLoading} = useGroupSubscriptionPrice(true);

  useEffect(() => {
    logEvent(getAnalytics(), 'subscription_view', {source: 'upgrade_screen'});
  }, []);

  // What the checkout (the web /subscribe page) charges.
  const displayPrice = upgradePriceUsd(price);

  const handleUpgrade = () => {
    logEvent(getAnalytics(), 'subscription_attempt', {
      ...(displayPrice !== null && {price_usd: displayPrice}),
      billing_period: 'annual',
    });
    setLoading(true);
    setCheckoutVisible(true);
    setLoading(false);
  };

  const handleCheckoutSuccess = (_subscriptionId: string) => {
    logEvent(getAnalytics(), 'subscription_complete', {
      ...(displayPrice !== null && {price_usd: displayPrice}),
      billing_period: 'annual',
      method: 'stripe',
    });
    setCheckoutVisible(false);
    navigation.goBack();
  };

  const handleCheckoutClose = () => {
    setCheckoutVisible(false);
  };

  return (
    <>
      <ScrollView style={styles.container}>
        <View style={styles.header}>
          <Icon name="crown" size={48} color="#2196F3" />
          <Text style={styles.title}>Upgrade {groupName}</Text>
          <Text style={styles.subtitle}>
            Get full access to all admin features
          </Text>
        </View>

        <View style={styles.priceCard}>
          {pricingLoading ? (
            <ActivityIndicator
              size="small"
              color="#2196F3"
              style={styles.pricingLoader}
              testID="pricing-loader"
            />
          ) : (
            <>
              {displayPrice !== null && (
                <View style={styles.priceRow}>
                  <Text style={styles.price}>{formatUsd(displayPrice)}</Text>
                  <Text style={styles.priceUnit}>/year</Text>
                </View>
              )}
              <Text style={styles.priceBreakdown}>
                {displayPrice !== null
                  ? 'Billed once annually for your entire group'
                  : PRICE_ON_PAYMENT_PAGE}
              </Text>
            </>
          )}
        </View>

        <View style={styles.featuresSection}>
          <Text style={styles.sectionTitle}>What's Included</Text>
          {FEATURES.map((feature, index) => (
            <View key={index} style={styles.featureRow}>
              <Icon name="check-circle" size={20} color="#4CAF50" />
              <Text style={styles.featureText}>{feature.text}</Text>
            </View>
          ))}
        </View>

        <View style={styles.ctaSection}>
          <TouchableOpacity
            style={styles.ctaButton}
            onPress={handleUpgrade}
            disabled={loading}
            testID="upgrade-now-button">
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Text style={styles.ctaText}>
                  {displayPrice !== null
                    ? `Upgrade Now — ${formatUsd(displayPrice)}/year`
                    : 'Upgrade Now'}
                </Text>
                <Icon name="arrow-right" size={20} color="#FFFFFF" />
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => navigation.goBack()}>
            <Text style={styles.secondaryText}>Maybe Later</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {checkoutVisible && (
        <SubscriptionWebView
          visible={checkoutVisible}
          groupId={groupId}
          groupName={groupName}
          userId={currentUser?.uid ?? ''}
          userEmail={currentUser?.email ?? ''}
          userName={currentUser?.displayName ?? ''}
          onSuccess={handleCheckoutSuccess}
          onClose={handleCheckoutClose}
          onError={handleCheckoutClose}
        />
      )}
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  header: {
    alignItems: 'center',
    padding: 24,
    paddingTop: 32,
    backgroundColor: '#FFFFFF',
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
    color: '#212121',
    marginTop: 16,
  },
  subtitle: {
    fontSize: 16,
    color: '#757575',
    marginTop: 8,
  },
  priceCard: {
    margin: 16,
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  pricingLoader: {
    marginVertical: 16,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  price: {
    fontSize: 48,
    fontWeight: '700',
    color: '#212121',
  },
  priceUnit: {
    fontSize: 20,
    marginLeft: 4,
    color: '#757575',
  },
  priceBreakdown: {
    fontSize: 14,
    color: '#757575',
    marginTop: 8,
    textAlign: 'center',
  },
  featuresSection: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    marginHorizontal: 16,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 16,
  },
  featureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  featureText: {
    fontSize: 16,
    marginLeft: 12,
    color: '#212121',
  },
  ctaSection: {
    padding: 16,
    paddingTop: 24,
  },
  ctaButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#2196F3',
    gap: 8,
  },
  ctaText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  secondaryButton: {
    alignItems: 'center',
    padding: 16,
  },
  secondaryText: {
    fontSize: 16,
    color: '#757575',
  },
});

export default SubscriptionUpgradeScreen;
