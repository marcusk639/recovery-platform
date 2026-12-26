import {useCallback, useEffect, useState} from 'react';
import {Alert} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import {
  collection,
  collectionGroup,
  getDocs,
  getFirestore,
  query,
  where,
} from '@react-native-firebase/firestore';
import {logger} from '../../../utils/logger';
import {
  SponsorshipRelationship,
  SponsorshipRequest,
  toRequestFromMe,
  toRequestToMe,
  toSponseeRelationship,
  toSponsorRelationship,
} from './mySponsorshipsRules';

/**
 * Loads my active sponsorships (both ways) and pending requests (both ways)
 * for MySponsorshipsScreen, and reloads them on pull to refresh.
 */
export function useMySponsorshipsData() {
  const currentUser = getAuth().currentUser;

  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeAsSponsor, setActiveAsSponsor] = useState<
    SponsorshipRelationship[]
  >([]);
  const [activeAsSponsee, setActiveAsSponsee] = useState<
    SponsorshipRelationship[]
  >([]);
  const [pendingRequestsToMe, setPendingRequestsToMe] = useState<
    SponsorshipRequest[]
  >([]);
  const [pendingRequestsFromMe, setPendingRequestsFromMe] = useState<
    SponsorshipRequest[]
  >([]);

  const loadSponsorshipData = useCallback(async () => {
    if (!currentUser) return;

    try {
      // Fetch active sponsorships where I'm the sponsor
      const sponsorSnapshot = await getDocs(
        query(
          collection(getFirestore(), 'sponsorships'),
          where('sponsorId', '==', currentUser.uid),
          where('status', '==', 'active'),
        ),
      );

      const sponsorRelationships: SponsorshipRelationship[] =
        sponsorSnapshot.docs.map(doc =>
          toSponsorRelationship(doc.id, doc.data()),
        );

      // Fetch active sponsorships where I'm the sponsee
      const sponseeSnapshot = await getDocs(
        query(
          collection(getFirestore(), 'sponsorships'),
          where('sponseeId', '==', currentUser.uid),
          where('status', '==', 'active'),
        ),
      );

      const sponseeRelationships: SponsorshipRelationship[] =
        sponseeSnapshot.docs.map(doc =>
          toSponseeRelationship(doc.id, doc.data()),
        );

      // Fetch pending requests sent to me (I'm a potential sponsor)
      const requestsToMeSnapshot = await getDocs(
        query(
          collectionGroup(getFirestore(), 'sponsorshipRequests'),
          where('sponsorId', '==', currentUser.uid),
          where('status', '==', 'pending'),
        ),
      );

      // groupId comes from the document path
      const requestsToMe: SponsorshipRequest[] = requestsToMeSnapshot.docs.map(
        doc => toRequestToMe(doc.id, doc.ref.path, doc.data(), currentUser.uid),
      );

      // Fetch pending requests I sent
      const requestsFromMeSnapshot = await getDocs(
        query(
          collectionGroup(getFirestore(), 'sponsorshipRequests'),
          where('sponseeId', '==', currentUser.uid),
          where('status', '==', 'pending'),
        ),
      );

      const requestsFromMe: SponsorshipRequest[] =
        requestsFromMeSnapshot.docs.map(doc =>
          toRequestFromMe(doc.id, doc.ref.path, doc.data()),
        );

      setActiveAsSponsor(sponsorRelationships);
      setActiveAsSponsee(sponseeRelationships);
      setPendingRequestsToMe(requestsToMe);
      setPendingRequestsFromMe(requestsFromMe);
    } catch (error) {
      logger.error('Error loading sponsorship data', error);
      Alert.alert(
        'Error',
        'Failed to load sponsorship data. Please try again.',
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser]);

  useEffect(() => {
    loadSponsorshipData();
  }, [loadSponsorshipData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    loadSponsorshipData();
  }, [loadSponsorshipData]);

  return {
    loading,
    refreshing,
    activeAsSponsor,
    activeAsSponsee,
    pendingRequestsToMe,
    pendingRequestsFromMe,
    loadSponsorshipData,
    onRefresh,
  };
}
