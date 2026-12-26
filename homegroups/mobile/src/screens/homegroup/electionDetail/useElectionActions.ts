import {useState} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {
  collection,
  doc,
  getFirestore,
  serverTimestamp,
  writeBatch,
} from '@react-native-firebase/firestore';
import type {ElectionDocument} from '../../../types/schema';

type Params = {
  electionId: string;
  groupId: string;
  election: ElectionDocument | null;
  currentUser: {uid: string} | null;
  loadData: () => Promise<void>;
};

/**
 * The election actions: self-nomination, voting, the admin phase changes and
 * the admin's winner assignment. Each one reloads the election on success and
 * alerts the error's message (or a fallback) on failure. The handlers keep
 * their names: the op-log suite finds the buttons by them.
 */
export function useElectionActions({
  electionId,
  groupId,
  election,
  currentUser,
  loadData,
}: Params) {
  const [submitting, setSubmitting] = useState(false);
  const [nomineeStatement, setNomineeStatement] = useState('');

  const handleNominateSelf = async () => {
    if (!currentUser) return;
    setSubmitting(true);
    try {
      const nominateFn = httpsCallable(getFunctions(), 'nominateForElection');
      await nominateFn({
        electionId,
        nomineeUserId: currentUser.uid,
        nomineeStatement: nomineeStatement.trim() || undefined,
      });
      Alert.alert('Success', 'You have been nominated.');
      await loadData();
      setNomineeStatement('');
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to nominate.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCastVote = async (nomineeUserId: string) => {
    setSubmitting(true);
    try {
      const voteFn = httpsCallable(getFunctions(), 'castElectionVote');
      await voteFn({electionId, nomineeUserId});
      await loadData();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to cast vote.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseElection = (assignWinner: boolean) => {
    Alert.alert(
      'Close Election',
      assignWinner
        ? 'Close election and auto-assign the winner to the service position?'
        : 'Close election and reveal results?',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Close Election',
          style: 'destructive',
          onPress: async () => {
            setSubmitting(true);
            try {
              const closeFn = httpsCallable(getFunctions(), 'closeElection');
              await closeFn({electionId, assignWinner});
              await loadData();
            } catch (error: any) {
              Alert.alert(
                'Error',
                error.message || 'Failed to close election.',
              );
            } finally {
              setSubmitting(false);
            }
          },
        },
      ],
    );
  };

  const handleTransitionToVoting = async () => {
    Alert.alert('Open Voting', 'Close nominations and open voting?', [
      {text: 'Cancel', style: 'cancel'},
      {
        text: 'Open Voting',
        onPress: async () => {
          setSubmitting(true);
          try {
            const openVotingFn = httpsCallable(
              getFunctions(),
              'openElectionVoting',
            );
            await openVotingFn({electionId, groupId});
            await loadData();
          } catch (error: any) {
            Alert.alert('Error', error.message || 'Failed to open voting.');
          } finally {
            setSubmitting(false);
          }
        },
      },
    ]);
  };

  const handleAssignWinner = async () => {
    if (!election?.result?.winnerId) return;
    setSubmitting(true);
    try {
      const batch = writeBatch(getFirestore());

      const positionRef = doc(
        collection(
          doc(collection(getFirestore(), 'groups'), groupId),
          'servicePositions',
        ),
        election.positionId,
      );
      batch.update(positionRef, {
        currentHolderId: election.result.winnerId,
        currentHolderName: election.result.winnerName,
        updatedAt: serverTimestamp(),
      });

      const electionRef = doc(
        collection(getFirestore(), 'group_elections'),
        electionId,
      );
      batch.update(electionRef, {
        winnerAssigned: true,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      Alert.alert(
        'Success',
        `${election.result.winnerName} has been assigned to ${election.positionName}.`,
      );
      await loadData();
    } catch (error: any) {
      Alert.alert('Error', error.message || 'Failed to assign winner.');
    } finally {
      setSubmitting(false);
    }
  };

  return {
    submitting,
    nomineeStatement,
    setNomineeStatement,
    handleNominateSelf,
    handleCastVote,
    handleCloseElection,
    handleTransitionToVoting,
    handleAssignWinner,
  };
}
