import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import type {Member} from './treasurerHandoffRules';

interface Props {
  item: Member;
  isSelected: boolean;
  /** Called with the member, or null when the selected row is pressed again. */
  onSelect: (member: Member | null) => void;
}

/** One selectable member in the transfer list. */
export function MemberRow({item, isSelected, onSelect}: Props) {
  return (
    <TouchableOpacity
      style={[styles.memberItem, isSelected && styles.memberItemSelected]}
      onPress={() => onSelect(isSelected ? null : item)}>
      <View style={styles.memberAvatar}>
        <Icon
          name="account"
          size={24}
          color={isSelected ? '#1976D2' : '#757575'}
        />
      </View>
      <View style={styles.memberInfo}>
        <Text
          style={[styles.memberName, isSelected && styles.memberNameSelected]}>
          {item.displayName}
        </Text>
        {item.role && <Text style={styles.memberRole}>{item.role}</Text>}
      </View>
      {isSelected && <Icon name="check-circle" size={24} color="#1976D2" />}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  memberItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 16,
    marginBottom: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  memberItemSelected: {
    borderColor: '#1976D2',
    backgroundColor: '#E3F2FD',
  },
  memberAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F5F5F5',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    fontSize: 16,
    fontWeight: '500',
    color: '#212121',
  },
  memberNameSelected: {
    color: '#1976D2',
  },
  memberRole: {
    fontSize: 13,
    color: '#757575',
    marginTop: 2,
  },
});
