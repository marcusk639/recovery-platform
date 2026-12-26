import React from 'react';
import {View, Text} from 'react-native';
import type {GroupMember} from '../../../types';
import {calculateSobrietyYears, membersWithPosition} from './groupMembersRules';
import {styles} from './styles';

/** Members holding a `position`, with their sobriety years when shown. */
export function ServicePositionsSection({members}: {members: GroupMember[]}) {
  const serviceMembers = membersWithPosition(members);

  if (serviceMembers.length === 0) {
    return null;
  }

  return (
    <View style={styles.servicePositionsContainer}>
      <Text style={styles.sectionTitle}>Service Positions</Text>

      {serviceMembers.map((member: GroupMember) => (
        <View key={member.id} style={styles.servicePositionItem}>
          <View style={styles.positionNameContainer}>
            <Text style={styles.positionName}>{member.position}</Text>
          </View>
          <View style={styles.positionMemberContainer}>
            <Text style={styles.positionMember}>{member.name}</Text>
            {member.sobrietyDate && member.showSobrietyDate === true && (
              <Text style={styles.positionSobriety}>
                {calculateSobrietyYears(member.sobrietyDate)} years
              </Text>
            )}
          </View>
        </View>
      ))}
    </View>
  );
}
