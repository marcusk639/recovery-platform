import {useState, useEffect, useCallback} from 'react';
import {Alert} from 'react-native';
import {
  collection,
  doc,
  getDoc,
  getFirestore,
} from '@react-native-firebase/firestore';
import type {ElectionDocument} from '../../../types/schema';
import {logger} from '../../../utils/logger';

/**
 * Loads group_elections/{electionId} on mount; `loadData` re-reads it (pull
 * to refresh and after every action). A missing document leaves the previous
 * election in place.
 */
export function useElectionData(electionId: string) {
  const [election, setElection] = useState<ElectionDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    setRefreshing(true);
    try {
      const electionDoc = await getDoc(
        doc(collection(getFirestore(), 'group_elections'), electionId),
      );

      if (electionDoc.exists()) {
        setElection({
          id: electionDoc.id,
          ...(electionDoc.data() as Omit<ElectionDocument, 'id'>),
        });
      }
    } catch (error) {
      logger.error('Error loading election', error);
      Alert.alert('Error', 'Failed to load election details.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [electionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return {election, loading, refreshing, loadData};
}
