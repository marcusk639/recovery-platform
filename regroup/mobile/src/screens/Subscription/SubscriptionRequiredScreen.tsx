import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { Routes } from '../../navigation/types';
import { useAppDispatch, useAppSelector } from '../../state/store';
import { houseKeys } from '../../state/queries/houseQueries';
import { logout } from '../../state/slices/userSlice';
import { RatsLogo } from '../../components/rats-logo/rats-logo';
import { RatsText } from '../../components/rats-text';
import RatsButton from '../../components/rats-button/rats-button';
import { color, fontSize, normalize } from '../../styles/theme';
import { openWebBilling } from '../../services/webBilling';

/**
 * Shown to operators (admin / superAdmin) whose subscription has lapsed.
 *
 * Provides three actions:
 *  1. "Manage Subscription" — opens /my-account (the Stripe billing portal)
 *                             in the browser (services/webBilling.ts)
 *  2. "I've subscribed"     — invalidates React Query user cache so the
 *                             gate re-evaluates without requiring a restart
 *  3. "Sign out"            — dispatches the logout thunk
 *  4. "Refunds and payment disputes" — only for the house's owner or manager
 *                             (moneyScreens): opens the Payment Dashboard,
 *                             where a lapsed operator may still refund and
 *                             answer payment disputes (owner decision OD-3).
 *                             The route is a root modal behind RequireHouseRole.
 *  5. "Delete account"      — opens the Delete account screen, the same one
 *                             Personal offers (password check, deleteAccount
 *                             callable). The gate replaces the whole tab
 *                             navigator, so without this a lapsed operator
 *                             could not delete in the app (App Store
 *                             5.1.1(v)). The route is a root modal, outside
 *                             the gate.
 */
interface Props {
  /** canReachMoneyScreens(gate): the caller may still refund and answer disputes. */
  moneyScreens?: boolean;
}

const SubscriptionRequiredScreen: React.FC<Props> = ({ moneyScreens = false }) => {
  const dispatch = useAppDispatch();
  const navigation = useNavigation<any>();
  const queryClient = useQueryClient();
  const currentUser = useAppSelector(s => s.user.user);

  const handleManageSubscription = () => {
    openWebBilling('my-account');
  };

  const handleRefreshSubscription = () => {
    // Invalidate user and house caches so the gate re-evaluates
    if (currentUser?.id) {
      queryClient.invalidateQueries({ queryKey: ['user', currentUser.id] });
    }
    if (currentUser?.houseId) {
      queryClient.invalidateQueries({
        queryKey: houseKeys.detail(currentUser.houseId),
      });
    }
    queryClient.invalidateQueries({ queryKey: ['paywall', 'config'] });
  };

  const handleSignOut = () => {
    dispatch(logout());
  };

  const handleOpenPayments = () => {
    navigation.navigate(Routes.PaymentDashboard, { lapsed: true });
  };

  const handleDeleteAccount = () => {
    navigation.navigate(Routes.DeleteAccount);
  };

  return (
    <View testID="subscription-required-screen" style={styles.container}>
      <RatsLogo imageStyle={styles.logo} />

      <RatsText
        translate={false}
        text="Your subscription has ended"
        style={styles.title}
      />

      <RatsText
        translate={false}
        text="To continue managing your house, renew your subscription on the Regroup web portal."
        style={styles.body}
      />

      <RatsButton
        testID="btn-manage-subscription"
        title="Manage Subscription"
        onPress={handleManageSubscription}
        containerStyle={styles.primaryButton}
      />

      <RatsButton
        testID="btn-refresh-subscription"
        title="I've Subscribed"
        onPress={handleRefreshSubscription}
        light
        containerStyle={styles.secondaryButton}
      />

      {moneyScreens && (
        <RatsButton
          testID="btn-lapsed-payments"
          title="Refunds and payment disputes"
          onPress={handleOpenPayments}
          light
          containerStyle={styles.secondaryButton}
        />
      )}

      <RatsText
        testID="btn-sign-out"
        translate={false}
        text="Sign out"
        style={styles.signOutLink}
        onPress={handleSignOut}
      />

      <RatsText
        testID="btn-delete-account"
        translate={false}
        text="Delete account"
        style={styles.deleteAccountLink}
        onPress={handleDeleteAccount}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.white,
    paddingHorizontal: normalize(24),
  },
  logo: {
    width: normalize(80),
    height: normalize(80),
    marginBottom: normalize(24),
  },
  title: {
    fontSize: fontSize.large,
    fontWeight: '700' as const,
    textAlign: 'center',
    color: color.black,
    marginBottom: normalize(12),
  },
  body: {
    fontSize: fontSize.regular,
    textAlign: 'center',
    color: color.dark_grey,
    marginBottom: normalize(32),
    lineHeight: normalize(22),
  },
  primaryButton: {
    width: '100%',
    height: normalize(48),
    marginBottom: normalize(12),
  },
  secondaryButton: {
    width: '100%',
    height: normalize(48),
    marginBottom: normalize(24),
    borderWidth: 1,
    borderColor: color.baby_blue,
  },
  signOutLink: {
    fontSize: fontSize.regular,
    color: color.baby_blue,
    textDecorationLine: 'underline',
  },
  deleteAccountLink: {
    fontSize: fontSize.regular,
    color: color.dark_grey,
    textDecorationLine: 'underline',
    marginTop: normalize(24),
  },
});

export default SubscriptionRequiredScreen;
