import React from 'react';
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import {RouteProp, useRoute} from '@react-navigation/native';
import {getAuth} from '@react-native-firebase/auth';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {GroupStackParamList} from '../../types/navigation';
import RecentChipsSection from './groupMilestones/RecentChipsSection';
import RecordMilestoneModal from './groupMilestones/RecordMilestoneModal';
import ShareCardModal from './groupMilestones/ShareCardModal';
import UpcomingSection from './groupMilestones/UpcomingSection';
import {styles} from './groupMilestones/styles';
import {useAnniversaryCard} from './groupMilestones/useAnniversaryCard';
import {useMilestonesData} from './groupMilestones/useMilestonesData';
import {useRecordMilestone} from './groupMilestones/useRecordMilestone';

type GroupMilestonesRouteProp = RouteProp<
  GroupStackParamList,
  'GroupMilestones'
>;

const GroupMilestonesScreen: React.FC = () => {
  const route = useRoute<GroupMilestonesRouteProp>();
  const {groupId, groupName} = route.params;
  const currentUser = getAuth().currentUser;

  const {data, loading, refreshing, isAdmin, loadData} = useMilestonesData(
    groupId,
    currentUser,
  );
  const card = useAnniversaryCard(groupName);
  const form = useRecordMilestone({
    groupId,
    currentUser,
    loadData,
    offerCard: card.offerCard,
  });

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color="#C9A84C" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={loadData} />
        }
        testID="milestones-scroll">
        {/* Upcoming Milestones Section */}
        <UpcomingSection
          upcoming={data.upcoming}
          isAdmin={isAdmin}
          onRecord={form.openRecordModal}
        />

        {/* Recent Chips Section */}
        <RecentChipsSection recent={data.recent} />
      </ScrollView>

      {/* FAB for admins */}
      {isAdmin && (
        <TouchableOpacity
          style={styles.fab}
          onPress={form.openRecordModalForNew}
          testID="milestones-fab">
          <Icon name="plus" size={28} color="#FFFFFF" />
        </TouchableOpacity>
      )}

      {/* Record Milestone Modal */}
      <RecordMilestoneModal form={form} />

      {/* Anniversary Card Share Modal */}
      <ShareCardModal groupName={groupName} card={card} />
    </View>
  );
};

export default GroupMilestonesScreen;
