import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import {format} from 'date-fns';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {GroupMemberEntity} from '../../../store/slices/membersSlice';
import {
  calculateSobrietyTime,
  formatPhoneNumber,
  formatSobrietyDate,
} from './memberDetailRules';
import {styles} from './styles';

type MemberProps = {member: GroupMemberEntity};

/** Initial, name, optional position and the Admin badge. */
export function MemberProfileHeader({member}: MemberProps) {
  return (
    <View style={styles.profileHeader}>
      <View style={styles.profileInitials}>
        <Text style={styles.initialsText}>
          {member.name.charAt(0).toUpperCase()}
        </Text>
      </View>
      <View style={styles.profileInfo}>
        <Text style={styles.profileName}>{member.name}</Text>
        {member.position && (
          <Text style={styles.profilePosition}>{member.position}</Text>
        )}
        {member.isAdmin && (
          <View style={styles.adminBadge}>
            <Icon name="crown" size={14} color="#FFA000" />
            <Text style={styles.adminBadgeText}>Admin</Text>
          </View>
        )}
      </View>
    </View>
  );
}

/**
 * Shown only when the member set showSobrietyDate to exactly true. Returns
 * the raw `&&` value, as the screen always rendered it: a '' date yields ''.
 */
export function SobrietySection({member}: MemberProps): React.ReactNode {
  return (
    member.sobrietyDate &&
    member.showSobrietyDate === true && (
      <View style={styles.infoSection}>
        <Text style={styles.infoLabel}>Sobriety Date</Text>
        <Text style={styles.infoValue}>
          {formatSobrietyDate(member.sobrietyDate)}
        </Text>
        <Text style={styles.sobrietyTime}>
          {calculateSobrietyTime(member.sobrietyDate)} of sobriety
        </Text>
      </View>
    )
  );
}

type PhoneProps = MemberProps & {
  onCall: (phoneNumber?: string) => void;
  onText: (phoneNumber?: string) => void;
};

/**
 * Shown only when the member has a number and allows sharing it. Returns the
 * raw `&&` value, as the screen always rendered it: a '' number yields ''.
 */
export function PhoneSection({
  member,
  onCall,
  onText,
}: PhoneProps): React.ReactNode {
  return (
    member.phoneNumber &&
    member.showPhoneNumber && (
      <View style={styles.infoSection}>
        <Text style={styles.infoLabel}>Phone Number</Text>
        <Text style={styles.infoValue}>
          {formatPhoneNumber(member.phoneNumber)}
        </Text>

        <View style={styles.phoneActionsContainer}>
          <TouchableOpacity
            style={styles.phoneActionButton}
            onPress={() => onCall(member.phoneNumber)}>
            <Icon name="phone" size={20} color="#4CAF50" />
            <Text style={[styles.phoneActionText, styles.callText]}>Call</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.phoneActionButton}
            onPress={() => onText(member.phoneNumber)}>
            <Icon name="message-text" size={20} color="#2196F3" />
            <Text style={[styles.phoneActionText, styles.smsText]}>Text</Text>
          </TouchableOpacity>
        </View>
      </View>
    )
  );
}

export function MemberSinceSection({member}: MemberProps) {
  return (
    <View style={styles.infoSection}>
      <Text style={styles.infoLabel}>Member Since</Text>
      <Text style={styles.infoValue}>
        {member.joinedAt ? format(member.joinedAt, 'MMMM d, yyyy') : 'Unknown'}
      </Text>
    </View>
  );
}
