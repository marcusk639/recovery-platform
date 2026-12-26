import {useState, useEffect, useCallback} from 'react';
import {Alert} from 'react-native';
import {getFunctions, httpsCallable} from '@react-native-firebase/functions';
import {
  collection,
  getDocs,
  getFirestore,
  orderBy,
  query,
  where,
} from '@react-native-firebase/firestore';
import {ConscienceVoteDocument} from '../../../types/schema';
import {logger} from '../../../utils/logger';

/**
 * The group's conscience votes, loaded on mount and on refresh, plus the
 * cast and close actions (each reloads the votes when it succeeds).
 */
export function useConscienceVotes(
  groupId: string,
  currentUser: {uid: string} | null,
) {
  const [votes, setVotes] = useState<ConscienceVoteDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [castingVote, setCastingVote] = useState<string | null>(null);

  const loadVotes = useCallback(async () => {
    setRefreshing(true);
    try {
      const snapshot = await getDocs(
        query(
          collection(getFirestore(), 'group_conscience_votes'),
          where('groupId', '==', groupId),
          orderBy('openedAt', 'desc'),
        ),
      );

      const loaded: ConscienceVoteDocument[] = snapshot.docs.map(doc => ({
        id: doc.id,
        ...(doc.data() as Omit<ConscienceVoteDocument, 'id'>),
      }));
      setVotes(loaded);
    } catch (error) {
      logger.error('Error loading votes', error);
      Alert.alert('Error', 'Failed to load votes. Please try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [groupId]);

  useEffect(() => {
    loadVotes();
  }, [loadVotes]);

  const handleCastVote = async (voteId: string, option: string) => {
    if (!currentUser) {
      Alert.alert('Error', 'You must be signed in to vote.');
      return;
    }

    setCastingVote(voteId);
    try {
      const castVoteFn = httpsCallable(getFunctions(), 'castConscienceVote');
      await castVoteFn({voteId, option});
      // Refresh to show updated selection
      await loadVotes();
    } catch (error: any) {
      logger.error('Error casting vote', error);
      Alert.alert('Error', error.message || 'Failed to cast vote.');
    } finally {
      setCastingVote(null);
    }
  };

  const handleCloseVote = async (voteId: string, voteTitle: string) => {
    Alert.alert(
      'Close Vote',
      `Are you sure you want to close the vote "${voteTitle}"? Results will be revealed to all members.`,
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Close Vote',
          style: 'destructive',
          onPress: async () => {
            try {
              const closeFn = httpsCallable(
                getFunctions(),
                'closeConscienceVote',
              );
              await closeFn({voteId});
              await loadVotes();
              Alert.alert(
                'Success',
                'Vote closed and results sent to members.',
              );
            } catch (error: any) {
              logger.error('Error closing vote', error);
              Alert.alert('Error', error.message || 'Failed to close vote.');
            }
          },
        },
      ],
    );
  };

  return {
    votes,
    loading,
    refreshing,
    castingVote,
    loadVotes,
    handleCastVote,
    handleCloseVote,
  };
}
