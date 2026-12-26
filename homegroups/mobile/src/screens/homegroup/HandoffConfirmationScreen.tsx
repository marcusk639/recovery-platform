import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {useRoute, RouteProp, useNavigation} from '@react-navigation/native';

import {GroupStackParamList} from '../../types/navigation';
import {BalanceSummary} from './handoffConfirmation/BalanceSummary';
import {HandoffBottomActions} from './handoffConfirmation/HandoffBottomActions';
import {
  HandoffClosedNotice,
  HandoffNotFound,
} from './handoffConfirmation/HandoffNotices';
import {
  HandoffTimeline,
  ReadyBanner,
} from './handoffConfirmation/HandoffTimeline';
import {HandoffUpsellModal} from './handoffConfirmation/HandoffUpsellModal';
import {
  HandoffWarning,
  TransferDetails,
  TransitionNotes,
} from './handoffConfirmation/TransferDetails';
import {useHandoffActions} from './handoffConfirmation/useHandoffActions';
import {useHandoffConfirmationData} from './handoffConfirmation/useHandoffConfirmationData';
import {
  HandoffConfirmationNavigation,
  useHandoffUpsell,
} from './handoffConfirmation/useHandoffUpsell';

type HandoffConfirmationScreenRouteProp = RouteProp<
  GroupStackParamList,
  'HandoffConfirmation'
>;

const HandoffConfirmationScreen: React.FC = () => {
  const route = useRoute<HandoffConfirmationScreenRouteProp>();
  const navigation = useNavigation<HandoffConfirmationNavigation>();
  const {groupId, groupName, handoffId} = route.params;

  const {handoff, currentStats, group, isLoading, balanceChange} =
    useHandoffConfirmationData(groupId, handoffId);

  const returnToTreasury = () =>
    navigation.popTo('GroupTreasury', {groupId, groupName});

  const {showUpsell, offerUpsellOrReturn, startTrial, dismissUpsell} =
    useHandoffUpsell({group, groupId, groupName, navigation, returnToTreasury});

  const {isCompleting, isCancelling, handleComplete, handleCancel} =
    useHandoffActions({
      groupId,
      groupName,
      handoffId,
      handoff,
      currentStats,
      navigation,
      onCompleted: offerUpsellOrReturn,
    });

  if (isLoading) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#1976D2" />
          <Text style={styles.loadingText}>Loading handoff details...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!handoff) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <HandoffNotFound onBack={() => navigation.goBack()} />
      </SafeAreaView>
    );
  }

  if (handoff.status !== 'accepted') {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <HandoffClosedNotice
          handoff={handoff}
          onBack={() => navigation.goBack()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
      <ScrollView style={styles.scrollView}>
        <ReadyBanner handoff={handoff} />
        <HandoffTimeline handoff={handoff} />
        <BalanceSummary
          handoff={handoff}
          currentStats={currentStats}
          balanceChange={balanceChange}
        />
        <TransferDetails handoff={handoff} />
        {handoff.transitionNotes && (
          <TransitionNotes notes={handoff.transitionNotes} />
        )}
        <HandoffWarning />
      </ScrollView>

      {/* Subscription upsell modal — shown after first successful handoff */}
      <HandoffUpsellModal
        visible={showUpsell}
        onStartTrial={startTrial}
        onDismiss={dismissUpsell}
      />

      <HandoffBottomActions
        isCompleting={isCompleting}
        isCancelling={isCancelling}
        onCancel={handleCancel}
        onComplete={handleComplete}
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
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#757575',
  },
});

export default HandoffConfirmationScreen;
