import React from 'react';
import {View, Text, TouchableOpacity, Image} from 'react-native';
import {getAuth} from '@react-native-firebase/auth';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {GroupMember, ServicePosition} from '../../../types';
import {logger} from '../../../utils/logger';
import {formatSobrietyDate, getInitials} from './groupMembersRules';
import type {RemovalTarget} from './useAdminRemoval';
import {styles} from './styles';

type Props = {
  item: GroupMember;
  memberPositions: Record<string, ServicePosition[]>;
  isAdmin: boolean;
  handleMemberPress: (member: GroupMember) => void;
  handleToggleAdmin: (member: GroupMember) => void;
  confirmRemoveMember: (member: GroupMember) => void;
  setRemovalTarget: (target: RemovalTarget) => void;
};

/** One member: avatar, name, badges, and the admin or removal actions. */
export function MemberRow({
  item,
  memberPositions,
  isAdmin,
  handleMemberPress,
  handleToggleAdmin,
  confirmRemoveMember,
  setRemovalTarget,
}: Props) {
  return (
    <TouchableOpacity
      style={styles.memberItem}
      onPress={() => handleMemberPress(item)}
      testID={`group-member-item-${item.id}`}>
      <View style={styles.memberInitialContainer}>
        {item.photoUrl ? (
          <Image
            source={{uri: item.photoUrl}}
            style={styles.memberPhoto}
            onError={() => {
              logger.debug('Failed to load member photo');
            }}
          />
        ) : (
          <Text style={styles.memberInitial}>{getInitials(item.name)}</Text>
        )}
      </View>

      <View style={styles.memberDetailsContainer}>
        <View style={styles.memberNameRow}>
          <Text style={styles.memberName}>{item.name}</Text>
          {item.isAdmin && (
            <View style={styles.adminBadge}>
              <Icon name="crown" size={14} color="#FFA000" />
              <Text style={styles.adminBadgeText}>Admin</Text>
            </View>
          )}
        </View>

        {memberPositions[item.id].length > 0 && (
          <View style={styles.servicePositionsContainer}>
            {memberPositions[item.id].map(position => (
              <View key={position.id} style={styles.servicePositionBadge}>
                <Icon name="badge-account" size={12} color="#2196F3" />
                <Text style={styles.servicePositionText}>{position.name}</Text>
              </View>
            ))}
          </View>
        )}

        {item.sobrietyDate && item.showSobrietyDate === true && (
          <View style={styles.sobrietyContainer}>
            <Icon name="calendar-check" size={12} color="#2196F3" />
            <Text style={styles.memberSobriety}>
              {formatSobrietyDate(item.sobrietyDate)}
            </Text>
          </View>
        )}
      </View>

      {isAdmin && !item.isAdmin && (
        <View style={styles.adminActions}>
          <TouchableOpacity
            onPress={() => handleToggleAdmin(item)}
            testID={`member-admin-toggle-${item.id}`}>
            <Icon name="account-plus-outline" size={20} color="#2196F3" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => confirmRemoveMember(item)}
            testID={`member-remove-button-${item.id}`}>
            <Icon name="account-remove-outline" size={20} color="#F44336" />
          </TouchableOpacity>
        </View>
      )}
      {!isAdmin &&
        item.isAdmin &&
        item.userId !== getAuth().currentUser?.uid && (
          <TouchableOpacity
            style={styles.removalBtn}
            onPress={() =>
              setRemovalTarget({id: item.userId, name: item.name || 'Admin'})
            }>
            <Text style={styles.removalBtnText}>Request Removal</Text>
          </TouchableOpacity>
        )}
    </TouchableOpacity>
  );
}
