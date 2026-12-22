import React, {useCallback, useState} from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {RouteProp, useRoute} from '@react-navigation/native';
import {getAuth} from '@react-native-firebase/auth';
import SubscriptionWebView from '../../components/payments/SubscriptionWebView';
import AdminValuePropModal from '../../components/payments/AdminValuePropModal';
import TrialStatusBanner from '../../components/subscription/TrialStatusBanner';
import GroupSwitcherModal from '../../components/groups/GroupSwitcherModal';
import OfflineBanner from '../../components/common/OfflineBanner';
import AdminRequestCard from '../../components/groups/AdminRequestCard';
import PendingAdminRequestsSection from '../../components/groups/PendingAdminRequestsSection';
import InviteShareSheet from '../../components/invites/InviteShareSheet';
import useTrialStatus from '../../hooks/useTrialStatus';
import type {GroupStackParamList} from '../../types/navigation';
import * as rules from './groupOverview/groupOverviewRules';
import {useGroupOverviewData} from './groupOverview/useGroupOverviewData';
import {useChatUnreadListener} from './groupOverview/useChatUnreadListener';
import {useGroupOverviewNavigation} from './groupOverview/useGroupOverviewNavigation';
import {useGroupSwitcherHeaderButton} from './groupOverview/useGroupSwitcherHeaderButton';
import {useAdminClaimFlow} from './groupOverview/useAdminClaimFlow';
import {useStripeConnectSetup} from './groupOverview/useStripeConnectSetup';
import {useMembershipActions} from './groupOverview/useMembershipActions';
import {ClaimSetupBanner} from './groupOverview/ClaimSetupBanner';
import {GroupInfoSection} from './groupOverview/GroupInfoSection';
import {MyServicePositionsSection} from './groupOverview/MyServicePositionsSection';
import {AdminActionsSection} from './groupOverview/AdminActionsSection';
import {NavTilesGrid} from './groupOverview/NavTilesGrid';
import {UpcomingMeetingsSection} from './groupOverview/UpcomingMeetingsSection';
import {
  AnnouncementsPreviewSection,
  CelebrationsSection,
  SponsorSection,
} from './groupOverview/GroupFeedSections';
import {MembershipActions} from './groupOverview/MembershipActions';
import {ClaimGroupModal} from './groupOverview/ClaimGroupModal';
import {StripeSetupModal} from './groupOverview/StripeSetupModal';

type GroupOverviewRoute = RouteProp<GroupStackParamList, 'GroupOverview'>;

const GroupOverviewScreen: React.FC = () => {
  const {groupId, groupName, showClaimBanner} =
    useRoute<GroupOverviewRoute>().params;
  const currentUser = getAuth().currentUser;
  const uid = currentUser?.uid;

  const data = useGroupOverviewData(groupId, uid || '');
  const {group, isMember, loadGroupData} = data;
  const trial = useTrialStatus(groupId);
  const isAdmin = rules.isGroupAdmin(group, uid);
  const isPremium = trial.isInTrial || trial.isActive;
  const hasPendingRequest = rules.hasPendingAdminRequest(group, uid);

  const {navigation, goTo, goToPremium} = useGroupOverviewNavigation(
    groupId,
    groupName,
    {isAdmin, isPremium},
  );
  const [switcherVisible, setSwitcherVisible] = useState(false);
  const [shareSheetVisible, setShareSheetVisible] = useState(false);
  const openSwitcher = useCallback(() => setSwitcherVisible(true), []);
  useGroupSwitcherHeaderButton(navigation, openSwitcher);
  useChatUnreadListener(groupId);

  const claim = useAdminClaimFlow(groupId, currentUser, !!showClaimBanner);
  const stripe = useStripeConnectSetup(groupId, !!currentUser);
  const membership = useMembershipActions({
    groupId,
    groupName,
    currentUser,
    hasPendingRequest,
    reload: loadGroupData,
    onLeft: () => navigation.goBack(),
  });

  if (!group) {
    return (
      <View style={styles.centered}>
        {data.loading ? (
          <ActivityIndicator size="large" color="#2196F3" />
        ) : (
          <Text>Group not found</Text>
        )}
      </View>
    );
  }

  const showClaimButton = rules.isGroupUnclaimed(group) && !isAdmin;
  const sponsorship = data.activeSponsorship;
  const openSponsorChat = () =>
    sponsorship &&
    navigation.navigate('SponsorChat', {
      groupId,
      groupName: group.name || '',
      sponsorId: sponsorship.sponsorId,
      sponseeId: sponsorship.sponseeId,
      sponsorName: sponsorship.sponsorName,
      sponseeName: sponsorship.sponseeName,
    });

  return (
    <View style={styles.container}>
      <OfflineBanner />
      {isAdmin && trial.isInTrial && (
        <TrialStatusBanner
          daysRemaining={trial.daysRemaining}
          onUpgrade={() =>
            navigation.navigate('AdminValueProp', {groupId, groupName})
          }
        />
      )}
      {claim.bannerVisible && !isAdmin && (
        <ClaimSetupBanner
          onDismiss={claim.dismissBanner}
          onAccept={claim.acceptBanner}
        />
      )}

      <ScrollView
        style={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={data.refreshing}
            onRefresh={loadGroupData}
          />
        }
        testID={`group-overview-screen-${groupId}`}>
        <GroupInfoSection
          group={group}
          showClaimButton={showClaimButton}
          onClaim={claim.openClaim}
        />
        {isAdmin && (group.pendingAdminRequests?.length ?? 0) > 0 && (
          <PendingAdminRequestsSection
            group={group}
            onRequestHandled={loadGroupData}
          />
        )}
        {isMember && !isAdmin && group.isClaimed && (
          <AdminRequestCard group={group} onRequestSubmitted={loadGroupData} />
        )}
        {isMember && (data.myServicePositions?.length ?? 0) > 0 && (
          <MyServicePositionsSection positions={data.myServicePositions} />
        )}
        {isAdmin && (
          <AdminActionsSection
            group={group}
            groupName={groupName}
            goTo={goTo}
            stripeLoading={stripe.loading}
            onOpenStripeGuide={stripe.openGuide}
          />
        )}
        <NavTilesGrid
          isMember={isMember}
          isAdmin={isAdmin}
          isSecretaryOrAdmin={rules.isSecretaryOrAdmin(
            group,
            data.members,
            uid,
          )}
          canDonate={rules.canReceiveDonations(group)}
          chatUnreadCount={data.chatUnreadCount}
          pendingReportCount={data.pendingReportCount}
          goTo={goTo}
          goToPremium={goToPremium}
          onInvite={() => setShareSheetVisible(true)}
        />
        {sponsorship && (
          <SponsorSection sponsorship={sponsorship} onChat={openSponsorChat} />
        )}
        <UpcomingMeetingsSection
          instances={data.instances}
          canEdit={isAdmin}
          onViewSchedule={() => goTo('GroupSchedule')}
          onEditInstance={instanceId =>
            navigation.navigate('EditMeetingInstance', {
              groupId,
              groupName,
              instanceId,
            })
          }
        />
        <AnnouncementsPreviewSection
          announcements={data.announcements}
          onSeeAll={() => goToPremium('GroupAnnouncements')}
        />
        <CelebrationsSection celebrations={data.celebrations} />
        <MembershipActions
          isMember={isMember}
          isAdmin={isAdmin}
          hasPendingRequest={hasPendingRequest}
          joining={membership.joining}
          leaving={membership.leaving}
          requesting={membership.requesting}
          onJoin={membership.join}
          onLeave={membership.leave}
          onRequestAdmin={membership.requestAdmin}
        />
      </ScrollView>

      <ClaimGroupModal
        visible={claim.claimVisible}
        message={claim.message}
        onChangeMessage={claim.setMessage}
        onRequestClose={claim.closeClaim}
        onCancel={claim.cancelClaim}
        onContinue={claim.continueToPayment}
      />
      <AdminValuePropModal
        visible={claim.valuePropVisible}
        onClose={claim.backToClaim}
        onContinue={claim.startPayment}
      />
      <SubscriptionWebView
        visible={claim.paymentVisible}
        onClose={claim.closePayment}
        onSuccess={claim.completeSubscription}
        onError={claim.failSubscription}
        userId={uid || ''}
        userEmail={currentUser?.email || ''}
        userName={currentUser?.displayName || ''}
        groupId={groupId}
        groupName={groupName}
        requestMessage={claim.message}
      />
      <StripeSetupModal
        visible={stripe.guideVisible}
        groupId={groupId}
        onCancel={stripe.closeGuide}
        onContinue={stripe.continueFromGuide}
      />
      <GroupSwitcherModal
        visible={switcherVisible}
        onClose={() => setSwitcherVisible(false)}
        currentGroupId={groupId}
      />
      <InviteShareSheet
        visible={shareSheetVisible}
        onClose={() => setShareSheetVisible(false)}
        groupId={groupId}
        groupName={group.name || groupName}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  scroll: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
  },
});

export default GroupOverviewScreen;
