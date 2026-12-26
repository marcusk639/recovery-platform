import {useEffect, useState} from 'react';
import {Alert} from 'react-native';
import type {User} from '@react-native-firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  onSnapshot,
  query,
  where,
} from '@react-native-firebase/firestore';

import {useAppDispatch} from '../../../store';
import {fetchGroupById} from '../../../store/slices/groupsSlice';
import {logger} from '../../../utils/logger';
import {memberDisplayName} from './treasurerHandoffRules';
import type {Member, PendingHandoff} from './treasurerHandoffRules';

/**
 * The group's other members (with their display names) and the group's
 * pending treasurer handoff, kept live from groups/{groupId}. Loads once per
 * groupId; fetches the group into the store when it is not there yet.
 */
export function useHandoffMembers(
  groupId: string,
  group: unknown,
  currentUser: User | null,
) {
  const dispatch = useAppDispatch();
  const [members, setMembers] = useState<Member[]>([]);
  const [pendingHandoff, setPendingHandoff] = useState<PendingHandoff | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadData();
    return subscribeToHandoffChanges();
    // Runs once per group, as before the split.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      // Fetch group if not in store
      if (!group) {
        dispatch(fetchGroupById(groupId));
      }

      // Fetch members
      const membersSnap = await getDocs(
        query(
          collection(getFirestore(), 'members'),
          where('groupId', '==', groupId),
        ),
      );

      const membersList: Member[] = [];
      for (const memberDoc of membersSnap.docs) {
        const data = memberDoc.data();
        if (data.userId && data.userId !== currentUser?.uid) {
          // Get user display name
          const userSnap = await getDoc(
            doc(collection(getFirestore(), 'users'), data.userId),
          );
          const userData = userSnap.data();

          membersList.push({
            id: memberDoc.id,
            userId: data.userId,
            displayName: memberDisplayName(userData, data),
            role: data.role,
          });
        }
      }

      setMembers(membersList);
    } catch (error) {
      logger.error('Error loading data', error);
      Alert.alert('Error', 'Failed to load member data.');
    } finally {
      setIsLoading(false);
    }
  };

  const subscribeToHandoffChanges = () => {
    // Subscribe to group changes to monitor pending handoff
    const unsubscribe = onSnapshot(
      doc(collection(getFirestore(), 'groups'), groupId),
      snapshot => {
        const data = snapshot.data();
        setPendingHandoff(data?.pendingTreasurerHandoff || null);
      },
      error => {
        logger.error('Error subscribing to handoff changes', error);
      },
    );

    return () => unsubscribe();
  };

  return {members, pendingHandoff, isLoading};
}
