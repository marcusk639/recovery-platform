import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

/** No members yet: an admin is offered Invite Members. */
export function MembersEmptyState({
  isAdmin,
  onInvite,
}: {
  isAdmin: boolean;
  onInvite: () => void;
}) {
  return (
    <View style={styles.emptyContainer}>
      <Icon
        name="account-group-outline"
        size={64}
        color="#BBDEFB"
        style={styles.emptyIcon}
      />
      <Text style={styles.emptyTitle}>No Members Yet</Text>
      <Text style={styles.emptyText}>
        {isAdmin
          ? 'Start building your group by inviting members. You can invite them via email or share an invite link.'
          : 'No members have joined this group yet. Check back later or contact a group admin.'}
      </Text>
      {isAdmin && (
        <TouchableOpacity
          style={styles.inviteButton}
          onPress={onInvite}
          testID="empty-state-invite-button">
          <Text style={styles.inviteButtonText}>Invite Members</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}
