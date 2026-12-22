import React, {useState} from 'react';
import {ActivityIndicator, StyleSheet, Text, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {RouteProp, useNavigation, useRoute} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../types/navigation';
import {useAppSelector} from '../../store';
import {selectAdminGroups} from '../../store/slices/groupsSlice';
import {selectMembersByGroupId} from '../../store/slices/membersSlice';
import AskAdminUpgradeModal from '../../components/payments/AskAdminUpgradeModal';
import {useTrialStatus} from '../../hooks/useTrialStatus';
import * as rules from './groupAnnouncements/announcementRules';
import {useAnnouncementsData} from './groupAnnouncements/useAnnouncementsData';
import {useCreateAnnouncementForm} from './groupAnnouncements/useCreateAnnouncementForm';
import {useMultiGroupAnnouncement} from './groupAnnouncements/useMultiGroupAnnouncement';
import {AnnouncementsList} from './groupAnnouncements/AnnouncementsList';
import {
  AdminAnnouncementActions,
  AskAdminButton,
  SubscriptionExpiredBanner,
} from './groupAnnouncements/AnnouncementActions';
import {CreateAnnouncementModal} from './groupAnnouncements/CreateAnnouncementModal';
import {MultiGroupAnnouncementModal} from './groupAnnouncements/MultiGroupAnnouncementModal';

type GroupAnnouncementsRoute = RouteProp<
  GroupStackParamList,
  'GroupAnnouncements'
>;

const GroupAnnouncementsScreen: React.FC = () => {
  const {groupId, groupName} = useRoute<GroupAnnouncementsRoute>().params;
  const navigation = useNavigation<StackNavigationProp<GroupStackParamList>>();
  const isSubscriptionActive = rules.isSubscriptionActive(
    useTrialStatus(groupId),
  );

  const data = useAnnouncementsData(groupId);
  const {group, isAdmin} = data;
  const groupMembers = useAppSelector(state =>
    selectMembersByGroupId(state, groupId),
  );
  const otherAdminGroups = rules.otherAdminGroups(
    useAppSelector(selectAdminGroups),
    groupId,
  );
  const canPostToMultipleGroups = isAdmin && otherAdminGroups.length >= 1;
  const [askAdminModalVisible, setAskAdminModalVisible] = useState(false);
  const form = useCreateAnnouncementForm(groupId);
  const multi = useMultiGroupAnnouncement(groupId, data.refetch);

  const goToUpgrade = () =>
    navigation.navigate('SubscriptionUpgrade', {groupId, groupName});
  const requireSubscription = (action: () => void) => () =>
    isSubscriptionActive ? action() : goToUpgrade();

  return (
    <SafeAreaView
      edges={UNDER_HEADER_EDGES}
      style={styles.container}
      testID={`group-announcements-screen-${groupId}`}>
      {data.loading && !data.refreshing ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator
            size="large"
            color="#2196F3"
            testID="announcements-loader"
          />
        </View>
      ) : data.error ? (
        <Text style={styles.errorText} testID="announcements-error-text">
          Error: {data.error}
        </Text>
      ) : (
        <View style={styles.announcementsContainer}>
          {isAdmin && !isSubscriptionActive && (
            <SubscriptionExpiredBanner onPress={goToUpgrade} />
          )}

          <AnnouncementsList
            announcements={data.announcements}
            isAdmin={isAdmin}
            refreshing={data.refreshing}
            onRefresh={data.loadAnnouncements}
            onDelete={data.handleDelete}
          />

          {isAdmin ? (
            <AdminAnnouncementActions
              onCreate={requireSubscription(form.open)}
              onPostToMultiple={
                canPostToMultipleGroups
                  ? requireSubscription(multi.open)
                  : undefined
              }
            />
          ) : (
            <AskAdminButton onPress={() => setAskAdminModalVisible(true)} />
          )}
        </View>
      )}
      <CreateAnnouncementModal form={form} />

      <AskAdminUpgradeModal
        visible={askAdminModalVisible}
        onClose={() => setAskAdminModalVisible(false)}
        groupId={groupId}
        adminName={rules.firstAdminName(group, groupMembers)}
        featureName="Announcements"
      />
      <MultiGroupAnnouncementModal
        post={multi}
        currentGroupName={group?.name}
        otherGroups={otherAdminGroups}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F5F5F5',
  },
  announcementsContainer: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorText: {
    color: '#F44336',
    textAlign: 'center',
    marginTop: 16,
  },
});

export default GroupAnnouncementsScreen;
