import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {TreasurerHandoff} from '../../../types/domain/treasurer-handoff';
import {sectionStyles} from './styles';

/** The outgoing and incoming treasurer, each under their initial. */
export function TransferDetails({handoff}: {handoff: TreasurerHandoff}) {
  return (
    <View style={sectionStyles.section}>
      <Text style={sectionStyles.sectionTitle}>Transfer Details</Text>
      <View style={styles.transferCard}>
        <View style={styles.transferRow}>
          <View style={styles.transferPerson}>
            <View style={styles.personAvatar}>
              <Text style={styles.personAvatarText}>
                {handoff.previousTreasurerName.charAt(0)}
              </Text>
            </View>
            <Text style={styles.personName}>
              {handoff.previousTreasurerName}
            </Text>
            <Text style={styles.personRole}>Current</Text>
          </View>
          <Icon name="arrow-right" size={24} color="#1976D2" />
          <View style={styles.transferPerson}>
            <View style={[styles.personAvatar, styles.personAvatarNew]}>
              <Text style={styles.personAvatarText}>
                {handoff.newTreasurerName.charAt(0)}
              </Text>
            </View>
            <Text style={styles.personName}>{handoff.newTreasurerName}</Text>
            <Text style={styles.personRole}>New</Text>
          </View>
        </View>
      </View>
    </View>
  );
}

/** The outgoing treasurer's notes for the incoming one. */
export function TransitionNotes({notes}: {notes: string}) {
  return (
    <View style={sectionStyles.section}>
      <Text style={sectionStyles.sectionTitle}>Your Transition Notes</Text>
      <View style={styles.notesCard}>
        <Text style={styles.notesText}>{notes}</Text>
      </View>
    </View>
  );
}

/** The closing reminder that completing gives up treasurer access. */
export function HandoffWarning() {
  return (
    <View style={styles.warningBanner}>
      <Icon name="alert" size={20} color="#F57C00" />
      <Text style={styles.warningText}>
        Once completed, you will no longer have treasurer access. This action
        cannot be undone.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  transferCard: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 16,
  },
  transferRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  transferPerson: {
    alignItems: 'center',
    flex: 1,
  },
  personAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#9E9E9E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  personAvatarNew: {
    backgroundColor: '#1976D2',
  },
  personAvatarText: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '600',
  },
  personName: {
    fontSize: 14,
    fontWeight: '500',
    color: '#212121',
    marginTop: 8,
    textAlign: 'center',
  },
  personRole: {
    fontSize: 11,
    color: '#757575',
    marginTop: 2,
  },
  notesCard: {
    backgroundColor: '#FFF8E1',
    borderRadius: 8,
    padding: 12,
    borderLeftWidth: 4,
    borderLeftColor: '#FF9800',
  },
  notesText: {
    fontSize: 14,
    color: '#424242',
    lineHeight: 20,
  },
  warningBanner: {
    flexDirection: 'row',
    backgroundColor: '#FFF3E0',
    margin: 16,
    padding: 12,
    borderRadius: 8,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    color: '#E65100',
    marginLeft: 8,
  },
});
