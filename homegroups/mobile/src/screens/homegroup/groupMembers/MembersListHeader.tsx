import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import type {GroupMember} from '../../../types';
import {ServicePositionsSection} from './ServicePositionsSection';
import {styles} from './styles';

type Props = {
  members: GroupMember[];
  isAdmin: boolean;
  onInvite: () => void;
  onViewVotes: () => void;
};

/** The count, Invite, View Admin Removal Votes, Service Positions, title. */
export function MembersListHeader({
  members,
  isAdmin,
  onInvite,
  onViewVotes,
}: Props) {
  return (
    <>
      <View style={styles.header}>
        <Text style={styles.memberCount}>{members.length} Members</Text>
        {isAdmin && (
          <TouchableOpacity
            style={styles.inviteButton}
            onPress={onInvite}
            testID="group-members-invite-button">
            <Text style={styles.inviteButtonText}>Invite</Text>
          </TouchableOpacity>
        )}
      </View>
      <TouchableOpacity style={styles.viewVotesBtn} onPress={onViewVotes}>
        <Text style={styles.viewVotesBtnText}>View Admin Removal Votes</Text>
      </TouchableOpacity>

      <ServicePositionsSection members={members} />

      <Text style={styles.sectionTitle}>All Members</Text>
    </>
  );
}
