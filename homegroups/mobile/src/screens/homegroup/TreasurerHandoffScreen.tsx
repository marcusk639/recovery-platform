import React, {useState, useMemo} from 'react';
import {
  View,
  Text,
  ActivityIndicator,
  ScrollView,
  TextInput,
  FlatList,
} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {UNDER_HEADER_EDGES} from '../../navigation/safeAreaEdges';
import {useRoute, RouteProp, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {getAuth} from '@react-native-firebase/auth';

import {GroupStackParamList} from '../../types/navigation';
import {useAppSelector} from '../../store';
import {selectGroupById} from '../../store/slices/groupsSlice';
import {MemberRow} from './treasurerHandoff/MemberRow';
import {NoAccessView} from './treasurerHandoff/NoAccessView';
import {RecipientCard} from './treasurerHandoff/RecipientCard';
import {SelectionFooter} from './treasurerHandoff/SelectionFooter';
import {WaitingCard} from './treasurerHandoff/WaitingCard';
import {styles} from './treasurerHandoff/styles';
import {
  emptyMembersText,
  filterMembersByName,
  isGroupTreasurer,
} from './treasurerHandoff/treasurerHandoffRules';
import type {Member} from './treasurerHandoff/treasurerHandoffRules';
import {useHandoffActions} from './treasurerHandoff/useHandoffActions';
import {useHandoffMembers} from './treasurerHandoff/useHandoffMembers';

type TreasurerHandoffScreenRouteProp = RouteProp<
  GroupStackParamList,
  'TreasurerHandoff'
>;
type TreasurerHandoffScreenNavigationProp = StackNavigationProp<
  GroupStackParamList,
  'TreasurerHandoff'
>;

/**
 * Passes the treasurer role from one member to another: a treasurer picks the
 * recipient, the recipient accepts or declines, and the initiator can cancel
 * while waiting. The handoff itself lives on groups/{id}.pendingTreasurerHandoff
 * and is changed only through callables.
 */
const TreasurerHandoffScreen: React.FC = () => {
  const route = useRoute<TreasurerHandoffScreenRouteProp>();
  const navigation = useNavigation<TreasurerHandoffScreenNavigationProp>();
  const {groupId} = route.params;

  const currentUser = getAuth().currentUser;
  const group = useAppSelector(state => selectGroupById(state, groupId));

  const {members, pendingHandoff, isLoading} = useHandoffMembers(
    groupId,
    group,
    currentUser,
  );
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [message, setMessage] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const {
    isSubmitting,
    handleInitiateHandoff,
    handleAcceptHandoff,
    handleDeclineHandoff,
    handleCancelHandoff,
  } = useHandoffActions({
    groupId,
    onInitiated: () => {
      setSelectedMember(null);
      setMessage('');
    },
    goBack: () => navigation.goBack(),
  });

  const isTreasurer = useMemo(() => {
    return isGroupTreasurer(group, currentUser?.uid);
  }, [group, currentUser]);

  const isPendingRecipient = useMemo(() => {
    return pendingHandoff?.toUserId === currentUser?.uid;
  }, [pendingHandoff, currentUser]);

  const isPendingInitiator = useMemo(() => {
    return pendingHandoff?.fromUserId === currentUser?.uid;
  }, [pendingHandoff, currentUser]);

  const filteredMembers = useMemo(
    () => filterMembersByName(members, searchQuery),
    [members, searchQuery],
  );

  const renderMemberItem = ({item}: {item: Member}) => (
    <MemberRow
      item={item}
      isSelected={selectedMember?.id === item.id}
      onSelect={setSelectedMember}
    />
  );

  if (isLoading) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#2196F3" />
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  // Pending Handoff - Recipient View
  if (pendingHandoff && isPendingRecipient) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <RecipientCard
            pendingHandoff={pendingHandoff}
            isSubmitting={isSubmitting}
            onDecline={handleDeclineHandoff}
            onAccept={handleAcceptHandoff}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Pending Handoff - Initiator View (Waiting)
  if (pendingHandoff && isPendingInitiator) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <WaitingCard
            toUserName={pendingHandoff.toUserName}
            isSubmitting={isSubmitting}
            onCancel={handleCancelHandoff}
          />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Not a treasurer - show info
  if (!isTreasurer) {
    return (
      <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
        <NoAccessView onGoBack={() => navigation.goBack()} />
      </SafeAreaView>
    );
  }

  // Initiator View - Select new treasurer
  return (
    <SafeAreaView edges={UNDER_HEADER_EDGES} style={styles.container}>
      <View style={styles.header}>
        <Icon name="account-switch" size={48} color="#FF9800" />
        <Text style={styles.headerTitle}>Transfer Treasurer Role</Text>
        <Text style={styles.headerSubtitle}>
          Select a group member to transfer the treasurer role to.
        </Text>
      </View>

      <View style={styles.searchContainer}>
        <Icon name="magnify" size={20} color="#757575" />
        <TextInput
          style={styles.searchInput}
          placeholder="Search members..."
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholderTextColor="#9E9E9E"
        />
      </View>

      <FlatList
        data={filteredMembers}
        renderItem={renderMemberItem}
        keyExtractor={item => item.id}
        style={styles.membersList}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyText}>
              {emptyMembersText(searchQuery)}
            </Text>
          </View>
        }
      />

      {selectedMember && (
        <SelectionFooter
          selectedMember={selectedMember}
          message={message}
          onChangeMessage={setMessage}
          isSubmitting={isSubmitting}
          onInitiate={() => handleInitiateHandoff(selectedMember, message)}
        />
      )}
    </SafeAreaView>
  );
};

export default TreasurerHandoffScreen;
