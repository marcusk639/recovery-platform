import {useState} from 'react';
import {Alert} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';
import {useAppDispatch} from '../../../store';
import {initiateAdminRemoval} from '../../../store/slices/adminRemovalSlice';

type GroupMembersScreenNavigationProp =
  StackNavigationProp<GroupStackParamList>;

export type RemovalTarget = {id: string; name: string};

/**
 * The Request Removal dialog: which admin it targets, the reason, and the
 * initiateAdminRemoval vote it starts.
 */
export function useAdminRemoval(groupId: string, groupName: string) {
  const navigation = useNavigation<GroupMembersScreenNavigationProp>();
  const dispatch = useAppDispatch();
  const [removalTarget, setRemovalTarget] = useState<RemovalTarget | null>(
    null,
  );
  const [removalReason, setRemovalReason] = useState('');
  const [initiating, setInitiating] = useState(false);

  const closeRemoval = () => {
    setRemovalTarget(null);
    setRemovalReason('');
  };

  const startVote = async () => {
    if (!removalTarget || !removalReason.trim()) return;
    setInitiating(true);
    try {
      await dispatch(
        initiateAdminRemoval({
          groupId,
          targetAdminId: removalTarget.id,
          targetAdminName: removalTarget.name,
          reason: removalReason.trim(),
        }),
      ).unwrap();
      setRemovalTarget(null);
      setRemovalReason('');
      Alert.alert(
        'Vote Initiated',
        'The group has been notified. The vote will close in 7 days.',
      );
      navigation.navigate('AdminRemovalRequests', {
        groupId,
        groupName,
      });
    } catch (err: any) {
      Alert.alert('Error', err || 'Failed to initiate removal vote.');
    } finally {
      setInitiating(false);
    }
  };

  return {
    removalTarget,
    setRemovalTarget,
    removalReason,
    setRemovalReason,
    initiating,
    closeRemoval,
    startVote,
  };
}
