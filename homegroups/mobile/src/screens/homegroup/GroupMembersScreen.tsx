import React, {useState} from 'react';
import {View, FlatList, ActivityIndicator, RefreshControl} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';

// Import types
import {GroupStackParamList} from '../../types/navigation';

// Import components
import GroupInviteModal from '../../components/groups/GroupInviteModal';
import {GroupMember} from '../../types';
import {useGroupMembersData} from './groupMembers/useGroupMembersData';
import {useMemberActions} from './groupMembers/useMemberActions';
import {useAdminRemoval} from './groupMembers/useAdminRemoval';
import {MemberRow} from './groupMembers/MemberRow';
import {MembersListHeader} from './groupMembers/MembersListHeader';
import {MembersEmptyState} from './groupMembers/MembersEmptyState';
import {RemovalRequestModal} from './groupMembers/RemovalRequestModal';
import {styles} from './groupMembers/styles';

type GroupMembersScreenRouteProp = RouteProp<
  GroupStackParamList,
  'GroupMembers'
>;
type GroupMembersScreenNavigationProp =
  StackNavigationProp<GroupStackParamList>;

const GroupMembersScreen: React.FC = () => {
  const route = useRoute<GroupMembersScreenRouteProp>();
  const navigation = useNavigation<GroupMembersScreenNavigationProp>();
  const {groupId} = route.params;

  const {
    members,
    loading,
    refreshing,
    loadData,
    memberPositions,
    isAdmin,
    groupName,
  } = useGroupMembersData(groupId);
  const [inviteModalVisible, setInviteModalVisible] = useState(false);
  const {handleMemberPress, handleToggleAdmin, confirmRemoveMember} =
    useMemberActions(groupId);
  const removal = useAdminRemoval(groupId, groupName);

  const renderMemberItem = ({item}: {item: GroupMember}) => {
    return (
      <MemberRow
        item={item}
        memberPositions={memberPositions}
        isAdmin={isAdmin}
        handleMemberPress={handleMemberPress}
        handleToggleAdmin={handleToggleAdmin}
        confirmRemoveMember={confirmRemoveMember}
        setRemovalTarget={removal.setRemovalTarget}
      />
    );
  };

  if (loading && !refreshing) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
      </View>
    );
  }

  return (
    <SafeAreaView
      edges={UNDER_HEADER_EDGES}
      style={styles.container}
      testID={`group-members-screen-${groupId}`}>
      <FlatList
        data={members}
        renderItem={renderMemberItem}
        keyExtractor={item => item.id}
        ListHeaderComponent={
          <MembersListHeader
            members={members}
            isAdmin={isAdmin}
            onInvite={() => setInviteModalVisible(true)}
            onViewVotes={() =>
              navigation.navigate('AdminRemovalRequests', {
                groupId,
                groupName,
              })
            }
          />
        }
        contentContainerStyle={styles.listContainer}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={loadData} />
        }
        ListEmptyComponent={
          <MembersEmptyState
            isAdmin={isAdmin}
            onInvite={() => setInviteModalVisible(true)}
          />
        }
        testID="group-members-list"
      />

      {/* Invite Modal */}
      <GroupInviteModal
        visible={inviteModalVisible}
        onClose={() => setInviteModalVisible(false)}
        groupId={groupId}
        groupName={groupName}
      />

      <RemovalRequestModal
        removalTarget={removal.removalTarget}
        removalReason={removal.removalReason}
        setRemovalReason={removal.setRemovalReason}
        initiating={removal.initiating}
        closeRemoval={removal.closeRemoval}
        startVote={removal.startVote}
      />
    </SafeAreaView>
  );
};

export default GroupMembersScreen;
