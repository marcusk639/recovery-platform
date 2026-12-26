import React, {useState} from 'react';
import {View, Text, FlatList, ActivityIndicator} from 'react-native';
import {useRoute, RouteProp} from '@react-navigation/native';
import {useAppSelector} from '../../store';
import {selectMembersByGroupId} from '../../store/slices/membersSlice';
import {GroupStackParamList} from '../../types/navigation';
import {RootState} from '../../store/types';
import {selectAllSponsorships} from '../../store/slices/sponsorshipSlice';
import {getAuth} from '@react-native-firebase/auth';
import {
  availableSponsorsOf,
  crossGroupSponsorToMember,
  hasActiveSponsorIn,
  SponsorListItem,
  sponsorKey,
  SponsorViewMode,
} from './groupSponsors/groupSponsorsRules';
import {useCrossGroupSponsors} from './groupSponsors/useCrossGroupSponsors';
import {useSponsorRequest} from './groupSponsors/useSponsorRequest';
import SponsorCard from './groupSponsors/SponsorCard';
import {
  ActiveSponsorBanner,
  SponsorsEmptyState,
  SponsorsViewToggle,
} from './groupSponsors/SponsorListParts';
import RequestSponsorshipModal from './groupSponsors/RequestSponsorshipModal';
import {styles} from './groupSponsors/styles';

type ScreenRouteProp = RouteProp<GroupStackParamList, 'GroupSponsors'>;

const GroupSponsorsScreen = () => {
  const route = useRoute<ScreenRouteProp>();
  const {groupId} = route.params;
  const currentUser = getAuth().currentUser;

  // ---- View mode toggle ----
  const [viewMode, setViewMode] = useState<SponsorViewMode>('this_group');
  const {crossGroupSponsors, crossGroupLoading} = useCrossGroupSponsors(
    viewMode,
    currentUser?.uid,
  );

  const members = useAppSelector((state: RootState) =>
    selectMembersByGroupId(state, groupId),
  );
  const sponsorships = useAppSelector(selectAllSponsorships);

  // Check if user already has an active sponsor in this group
  const hasActiveSponsor = hasActiveSponsorIn(
    sponsorships,
    groupId,
    currentUser?.uid,
  );

  const availableSponsors = availableSponsorsOf(members, currentUser?.uid);

  // The list displayed depends on the view mode
  const sponsorsToShow: SponsorListItem[] =
    viewMode === 'this_group'
      ? availableSponsors
      : crossGroupSponsors.map(crossGroupSponsorToMember);

  const request = useSponsorRequest({
    groupId,
    viewMode,
    crossGroupSponsors,
    hasActiveSponsor,
  });

  const renderSponsor = ({item: member}: {item: SponsorListItem}) => (
    <SponsorCard
      member={member}
      viewMode={viewMode}
      hasActiveSponsor={hasActiveSponsor}
      onRequest={request.handleRequestSponsor}
    />
  );

  return (
    <View style={styles.container}>
      <SponsorsViewToggle viewMode={viewMode} onChange={setViewMode} />

      {crossGroupLoading && viewMode === 'my_groups' ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
          <Text style={styles.loadingText}>
            Loading sponsors from your groups...
          </Text>
        </View>
      ) : (
        <FlatList
          data={sponsorsToShow}
          renderItem={renderSponsor}
          keyExtractor={sponsorKey}
          contentContainerStyle={styles.listContent}
          testID="sponsors-list"
          ListHeaderComponent={
            hasActiveSponsor ? <ActiveSponsorBanner /> : undefined
          }
          ListEmptyComponent={<SponsorsEmptyState viewMode={viewMode} />}
        />
      )}

      {/* Request Sponsorship Modal */}
      <RequestSponsorshipModal
        visible={request.requestModalVisible}
        selectedSponsor={request.selectedSponsor}
        viewMode={viewMode}
        requestMessage={request.requestMessage}
        onChangeMessage={request.setRequestMessage}
        submitting={request.submitting}
        onClose={request.closeRequestModal}
        onSubmit={request.handleSubmitRequest}
      />
    </View>
  );
};

export default GroupSponsorsScreen;
