import React, {useEffect} from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {getAuth} from '@react-native-firebase/auth';
import {GroupStackParamList} from '../../types/navigation';
import {useAppSelector} from '../../store';
import {selectGroupById} from '../../store/slices/groupsSlice';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {
  isConscienceAdmin,
  splitVotes,
} from './groupConscience/groupConscienceRules';
import {useConscienceVotes} from './groupConscience/useConscienceVotes';
import OpenVoteCard from './groupConscience/OpenVoteCard';
import ClosedVoteCard from './groupConscience/ClosedVoteCard';
import {styles} from './groupConscience/styles';

type GroupConscienceRouteProp = RouteProp<
  GroupStackParamList,
  'GroupConscience'
>;
type GroupConscienceNavigationProp = StackNavigationProp<GroupStackParamList>;

const GroupConscienceScreen: React.FC = () => {
  const route = useRoute<GroupConscienceRouteProp>();
  const navigation = useNavigation<GroupConscienceNavigationProp>();
  const {groupId, groupName} = route.params;
  const currentUser = getAuth().currentUser;

  const group = useAppSelector(state => selectGroupById(state, groupId));
  const isAdmin = isConscienceAdmin(group, currentUser?.uid);

  // Set header button for admins
  useEffect(() => {
    if (isAdmin) {
      navigation.setOptions({
        headerRight: () => (
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() =>
              navigation.navigate('CreateConscienceVote', {groupId, groupName})
            }
            testID="new-vote-header-button">
            <Icon name="plus" size={22} color="#2196F3" />
          </TouchableOpacity>
        ),
      });
    }
  }, [navigation, isAdmin, groupId, groupName]);

  // After the header effect, so the header is set before the first load.
  const {
    votes,
    loading,
    refreshing,
    castingVote,
    loadVotes,
    handleCastVote,
    handleCloseVote,
  } = useConscienceVotes(groupId, currentUser);

  const {openVotes, closedVotes} = splitVotes(votes);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={loadVotes} />
      }
      testID="group-conscience-screen">
      {/* Header */}
      <View style={styles.pageHeader}>
        <Icon name="vote" size={28} color="#2196F3" />
        <Text style={styles.pageHeaderTitle}>Group Conscience</Text>
        <Text style={styles.pageHeaderSubtitle}>
          Democratic voting for group decisions
        </Text>
      </View>

      {/* Open Votes */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>
          Active Votes ({openVotes.length})
        </Text>
        {openVotes.length > 0 ? (
          <View testID="conscience-votes-list">
            {openVotes.map(vote => (
              <OpenVoteCard
                key={vote.id}
                vote={vote}
                currentUser={currentUser}
                isCasting={castingVote === vote.id}
                isAdmin={isAdmin}
                onCast={handleCastVote}
                onClose={handleCloseVote}
              />
            ))}
          </View>
        ) : (
          <Text style={styles.emptyStateText} testID="conscience-votes-empty">
            No active votes at this time.
          </Text>
        )}
        {isAdmin && (
          <TouchableOpacity
            style={styles.newVoteButton}
            onPress={() =>
              navigation.navigate('CreateConscienceVote', {groupId, groupName})
            }
            testID="new-vote-button">
            <Icon
              name="plus"
              size={18}
              color="#FFFFFF"
              style={styles.iconSpacer}
            />
            <Text style={styles.newVoteButtonText}>Start New Vote</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Past Votes */}
      {closedVotes.length > 0 && (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>
            Past Votes ({closedVotes.length})
          </Text>
          {closedVotes.map(vote => (
            <ClosedVoteCard key={vote.id} vote={vote} />
          ))}
        </View>
      )}

      <View style={styles.bottomSpacer} />
    </ScrollView>
  );
};

export default GroupConscienceScreen;
