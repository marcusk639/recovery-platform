import React from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {useAppSelector} from '../../store';
import {selectUserData} from '../../store/slices/authSlice';
import {ProfileStackParamList} from '../../types/navigation';
import {SponsorshipRelationship} from './mySponsorships/mySponsorshipsRules';
import {useMySponsorshipsData} from './mySponsorships/useMySponsorshipsData';
import {useSponsorshipActions} from './mySponsorships/useSponsorshipActions';
import {
  RequestsFromMeSection,
  RequestsToMeSection,
} from './mySponsorships/RequestSections';
import {
  MySponseesSection,
  MySponsorSection,
} from './mySponsorships/ActiveSponsorshipSections';
import {
  SponsorAvailability,
  SponsorshipsEmptyState,
} from './mySponsorships/StatusBlocks';
import {styles} from './mySponsorships/styles';

type MySponsorshipsNavigationProp = StackNavigationProp<ProfileStackParamList>;

const MySponsorshipsScreen: React.FC = () => {
  const navigation = useNavigation<MySponsorshipsNavigationProp>();
  const userData = useAppSelector(selectUserData);
  const {
    loading,
    refreshing,
    activeAsSponsor,
    activeAsSponsee,
    pendingRequestsToMe,
    pendingRequestsFromMe,
    loadSponsorshipData,
    onRefresh,
  } = useMySponsorshipsData();
  const {
    processingRequest,
    handleAcceptRequest,
    handleRejectRequest,
    handleEndSponsorship,
  } = useSponsorshipActions(loadSponsorshipData);

  const navigateToSponsorChat = (sponsorship: SponsorshipRelationship) => {
    // Navigate to the group stack's sponsor chat
    navigation.getParent()?.navigate('Home', {
      screen: 'SponsorChat',
      params: {
        groupId: sponsorship.groupId,
        groupName: sponsorship.groupName || '',
        sponsorId: sponsorship.sponsorId,
        sponseeId: sponsorship.sponseeId,
        sponsorName: sponsorship.sponsorName,
        sponseeName: sponsorship.sponseeName,
      },
    });
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
        <Text style={styles.loadingText}>Loading sponsorships...</Text>
      </View>
    );
  }

  const hasNoContent =
    activeAsSponsor.length === 0 &&
    activeAsSponsee.length === 0 &&
    pendingRequestsToMe.length === 0 &&
    pendingRequestsFromMe.length === 0;

  return (
    <ScrollView
      style={styles.container}
      testID="my-sponsorships-list"
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
      }>
      {hasNoContent ? (
        <SponsorshipsEmptyState />
      ) : (
        <>
          {pendingRequestsToMe.length > 0 && (
            <RequestsToMeSection
              pendingRequestsToMe={pendingRequestsToMe}
              processingRequest={processingRequest}
              onAccept={handleAcceptRequest}
              onDecline={handleRejectRequest}
            />
          )}

          {pendingRequestsFromMe.length > 0 && (
            <RequestsFromMeSection
              pendingRequestsFromMe={pendingRequestsFromMe}
            />
          )}

          {activeAsSponsee.length > 0 && (
            <MySponsorSection
              sponsorships={activeAsSponsee}
              onMessage={navigateToSponsorChat}
              onEnd={handleEndSponsorship}
            />
          )}

          {activeAsSponsor.length > 0 && (
            <MySponseesSection
              sponsorships={activeAsSponsor}
              onMessage={navigateToSponsorChat}
              onEnd={handleEndSponsorship}
            />
          )}
        </>
      )}

      <SponsorAvailability
        isAvailable={userData?.sponsorSettings?.isAvailable}
      />
    </ScrollView>
  );
};

export default MySponsorshipsScreen;
