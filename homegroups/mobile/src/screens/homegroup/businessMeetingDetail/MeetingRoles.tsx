import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {shared} from './styles';

type Props = {chairName: string; secretaryName: string};

/** The meeting's chair and secretary. */
export function MeetingRoles({chairName, secretaryName}: Props) {
  return (
    <View style={shared.section}>
      <Text style={shared.sectionTitle}>Meeting Roles</Text>
      <View style={styles.rolesContainer}>
        <View style={styles.roleItem}>
          <Icon name="account-tie" size={24} color="#2196F3" />
          <View style={styles.roleInfo}>
            <Text style={styles.roleLabel}>Chair</Text>
            <Text style={styles.roleName}>{chairName}</Text>
          </View>
        </View>
        <View style={styles.roleItem}>
          <Icon name="pencil-box" size={24} color="#4CAF50" />
          <View style={styles.roleInfo}>
            <Text style={styles.roleLabel}>Secretary</Text>
            <Text style={styles.roleName}>{secretaryName}</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rolesContainer: {
    flexDirection: 'row',
    paddingBottom: 16,
  },
  roleItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  roleInfo: {
    marginLeft: 12,
  },
  roleLabel: {
    fontSize: 12,
    color: '#757575',
  },
  roleName: {
    fontSize: 14,
    fontWeight: '600',
    color: '#212121',
  },
});
