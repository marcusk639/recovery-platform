import {Alert} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import type {GroupStackParamList} from '../../../types/navigation';
import {useAppDispatch} from '../../../store';
import {toggleAdmin, removeMember} from '../../../store/slices/membersSlice';
import type {GroupMember} from '../../../types';

type GroupMembersScreenNavigationProp =
  StackNavigationProp<GroupStackParamList>;

/** Opening a member, and the admin's confirm-then-dispatch row actions. */
export function useMemberActions(groupId: string) {
  const navigation = useNavigation<GroupMembersScreenNavigationProp>();
  const dispatch = useAppDispatch();

  const handleMemberPress = (member: GroupMember) => {
    navigation.navigate('GroupMemberDetails', {
      groupId,
      memberId: member.id,
    });
  };

  const handleToggleAdmin = (member: GroupMember) => {
    Alert.alert(
      'Toggle Admin',
      'Are you sure you want to make this member an admin?',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Toggle',
          onPress: () =>
            dispatch(toggleAdmin({groupId, userId: member.userId})),
        },
      ],
    );
  };

  const confirmRemoveMember = (member: GroupMember) => {
    Alert.alert(
      'Remove Member',
      'Are you sure you want to remove this member from the group?',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'Remove',
          onPress: () =>
            dispatch(removeMember({groupId, userId: member.userId})),
        },
      ],
    );
  };

  return {handleMemberPress, handleToggleAdmin, confirmRemoveMember};
}
