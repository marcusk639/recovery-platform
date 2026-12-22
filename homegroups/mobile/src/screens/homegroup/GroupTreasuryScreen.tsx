import React, {useState} from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {RouteProp, useRoute} from '@react-navigation/native';
import {getAuth} from '@react-native-firebase/auth';
import type {GroupStackParamList} from '../../types/navigation';
import {useAppSelector} from '../../store';
import {
  selectAcceptedHandoffsForUser,
  selectPendingHandoffsForUser,
} from '../../store/slices/treasurerHandoffSlice';
import EditTransactionModal from '../../components/treasury/EditTransactionModal';
import AskAdminUpgradeModal from '../../components/payments/AskAdminUpgradeModal';
import {FEATURE_FLAGS} from '../../config/featureFlags';
import {useTrialStatus} from '../../hooks/useTrialStatus';
import {
  handoffsForGroup,
  isSubscriptionActive,
} from './groupTreasury/treasuryRules';
import {useGroupTreasuryData} from './groupTreasury/useGroupTreasuryData';
import {useTreasuryRole} from './groupTreasury/useTreasuryRole';
import {useTreasuryNavigation} from './groupTreasury/useTreasuryNavigation';
import {usePrudentReserveEditor} from './groupTreasury/usePrudentReserveEditor';
import {useTransactionEditor} from './groupTreasury/useTransactionEditor';
import {
  AskAdminBanner,
  SubscriptionExpiredBanner,
} from './groupTreasury/TreasuryBanners';
import {TreasurySummary} from './groupTreasury/TreasurySummary';
import {TreasuryActions, TreasuryLinks} from './groupTreasury/TreasuryActions';
import {HandoffAlerts} from './groupTreasury/HandoffAlerts';
import {TreasurerHandoffActions} from './groupTreasury/TreasurerHandoffActions';
import {TransactionsSection} from './groupTreasury/TransactionsSection';
import {PrudentReserveModal} from './groupTreasury/PrudentReserveModal';

type GroupTreasuryRoute = RouteProp<GroupStackParamList, 'GroupTreasury'>;

const GroupTreasuryScreen: React.FC = () => {
  const {groupId, groupName} = useRoute<GroupTreasuryRoute>().params;
  const currentUser = getAuth().currentUser;
  const uid = currentUser?.uid;

  const data = useGroupTreasuryData(groupId, currentUser);
  const {group, treasuryStats} = data;
  const role = useTreasuryRole(groupId, group, uid);
  const {isAdmin, isTreasurer, canManage, treasurerPosition} = role;
  const subscriptionActive = isSubscriptionActive(useTrialStatus(groupId));
  const nav = useTreasuryNavigation(groupId, groupName, subscriptionActive);
  const reserve = usePrudentReserveEditor(
    groupId,
    treasuryStats?.prudentReserve,
  );
  const editor = useTransactionEditor(canManage, data.refetchTransactions);
  const [askAdminVisible, setAskAdminVisible] = useState(false);
  const pending = handoffsForGroup(
    useAppSelector(selectPendingHandoffsForUser),
    groupId,
  );
  const accepted = handoffsForGroup(
    useAppSelector(selectAcceptedHandoffsForUser),
    groupId,
  );

  if (data.isLoading) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
          <Text style={styles.loadingText}>Loading treasury data...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={UNDER_HEADER_EDGES}
      style={styles.container}
      testID={`group-treasury-screen-${groupId}`}>
      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={data.refreshing}
            onRefresh={data.onRefresh}
          />
        }>
        {canManage && !subscriptionActive && (
          <SubscriptionExpiredBanner
            onPress={() => nav.goTo('SubscriptionUpgrade')}
          />
        )}
        {treasuryStats && (
          <TreasurySummary
            stats={treasuryStats}
            canEditReserve={canManage}
            onEditReserve={reserve.open}
          />
        )}
        {!canManage && (
          <AskAdminBanner onPress={() => setAskAdminVisible(true)} />
        )}
        <TreasuryActions
          canManage={canManage}
          onAddTransaction={nav.addTransaction}
          onGenerateReport={() => nav.goTo('TreasuryReport')}
        />
        <TreasuryLinks
          canManage={canManage}
          showTrends={
            isAdmin && FEATURE_FLAGS.SHOW_V4_ANALYTICS_TREASURY_TRENDS
          }
          goTo={nav.goTo}
        />
        <HandoffAlerts
          pending={pending}
          accepted={accepted}
          onReview={id => nav.openHandoff('HandoffRequest', id)}
          onComplete={id => nav.openHandoff('HandoffConfirmation', id)}
        />
        {isTreasurer && treasurerPosition && (
          <TreasurerHandoffActions
            onTransferRole={() => nav.initiateHandoff(treasurerPosition.id)}
            onViewHistory={() => nav.goTo('HandoffHistory')}
          />
        )}
        <TransactionsSection
          transactions={data.transactions}
          canManage={canManage}
          onPressItem={editor.select}
          onAdd={nav.addTransaction}
        />
      </ScrollView>

      <PrudentReserveModal editor={reserve} />
      <EditTransactionModal
        visible={editor.visible}
        transaction={editor.selected}
        groupId={groupId}
        onClose={editor.close}
      />
      <AskAdminUpgradeModal
        visible={askAdminVisible}
        onClose={() => setAskAdminVisible(false)}
        groupId={groupId}
        adminName={role.firstAdminDisplayName}
        featureName="Treasury Management"
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  scrollView: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 10,
    fontSize: 16,
    color: '#757575',
  },
});

export default GroupTreasuryScreen;
