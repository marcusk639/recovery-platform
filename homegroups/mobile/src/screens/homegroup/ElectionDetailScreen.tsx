import React, {useEffect} from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import {RouteProp, useRoute, useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {getAuth} from '@react-native-firebase/auth';
import {GroupStackParamList} from '../../types/navigation';
import {useAppSelector} from '../../store';
import {selectGroupById} from '../../store/slices/groupsSlice';
import ElectionHeaderBadge from './electionDetail/ElectionHeaderBadge';
import NominationsSection from './electionDetail/NominationsSection';
import ResultsSection from './electionDetail/ResultsSection';
import VotingSection from './electionDetail/VotingSection';
import {
  activeNominees,
  isGroupAdmin,
  isNominee,
  myVoteFor,
} from './electionDetail/electionDetailRules';
import {styles} from './electionDetail/styles';
import {useElectionActions} from './electionDetail/useElectionActions';
import {useElectionData} from './electionDetail/useElectionData';

type ElectionDetailRouteProp = RouteProp<GroupStackParamList, 'ElectionDetail'>;
type ElectionDetailNavigationProp = StackNavigationProp<GroupStackParamList>;

const ElectionDetailScreen: React.FC = () => {
  const route = useRoute<ElectionDetailRouteProp>();
  const navigation = useNavigation<ElectionDetailNavigationProp>();
  const {groupId, electionId} = route.params;
  const currentUser = getAuth().currentUser;

  const group = useAppSelector(state => selectGroupById(state, groupId));
  const isAdmin = isGroupAdmin(group, currentUser?.uid);

  const {election, loading, refreshing, loadData} = useElectionData(electionId);
  const {
    submitting,
    nomineeStatement,
    setNomineeStatement,
    handleNominateSelf,
    handleCastVote,
    handleCloseElection,
    handleTransitionToVoting,
    handleAssignWinner,
  } = useElectionActions({
    electionId,
    groupId,
    election,
    currentUser,
    loadData,
  });

  useEffect(() => {
    if (election) {
      navigation.setOptions({
        title: `Election: ${election.positionName}`,
        headerRight: () => <ElectionHeaderBadge status={election.status} />,
      });
    }
  }, [navigation, election]);

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#2196F3" />
      </View>
    );
  }

  if (!election) {
    return (
      <View style={styles.loadingContainer}>
        <Text style={styles.errorText}>Election not found.</Text>
      </View>
    );
  }

  const nonWithdrawnNominees = activeNominees(election);
  const myVote = myVoteFor(election, currentUser);
  const iAmNominated = isNominee(nonWithdrawnNominees, currentUser?.uid);

  return (
    <ScrollView
      style={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={loadData} />
      }
      testID="election-detail-screen">
      {/* NOMINATIONS OPEN */}
      {election.status === 'nominations_open' && (
        <NominationsSection
          nonWithdrawnNominees={nonWithdrawnNominees}
          iAmNominated={iAmNominated}
          isAdmin={isAdmin}
          submitting={submitting}
          nomineeStatement={nomineeStatement}
          setNomineeStatement={setNomineeStatement}
          handleNominateSelf={handleNominateSelf}
          handleTransitionToVoting={handleTransitionToVoting}
        />
      )}

      {/* VOTING OPEN */}
      {election.status === 'voting_open' && (
        <VotingSection
          nonWithdrawnNominees={nonWithdrawnNominees}
          myVote={myVote}
          isAdmin={isAdmin}
          submitting={submitting}
          handleCastVote={handleCastVote}
          handleCloseElection={handleCloseElection}
        />
      )}

      {/* CLOSED */}
      {election.status === 'closed' && election.result && (
        <ResultsSection
          election={election}
          result={election.result}
          nonWithdrawnNominees={nonWithdrawnNominees}
          isAdmin={isAdmin}
          submitting={submitting}
          handleAssignWinner={handleAssignWinner}
        />
      )}

      <View style={styles.bottomSpacer} />
    </ScrollView>
  );
};

export default ElectionDetailScreen;
