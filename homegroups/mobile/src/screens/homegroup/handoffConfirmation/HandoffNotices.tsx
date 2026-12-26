import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {TreasurerHandoff} from '../../../types/domain/treasurer-handoff';

/** Shown when the handoff could not be loaded. */
export function HandoffNotFound({onBack}: {onBack: () => void}) {
  return (
    <View style={styles.errorContainer}>
      <Icon name="alert-circle" size={48} color="#F44336" />
      <Text style={styles.errorTitle}>Handoff Not Found</Text>
      <Text style={styles.errorText}>
        This handoff request could not be found.
      </Text>
      <TouchableOpacity style={styles.backButton} onPress={onBack}>
        <Text style={styles.backButtonText}>Go Back</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Shown for a handoff that is not (or no longer) awaiting confirmation. */
export function HandoffClosedNotice({
  handoff,
  onBack,
}: {
  handoff: TreasurerHandoff;
  onBack: () => void;
}) {
  return (
    <View style={styles.errorContainer}>
      <Icon
        name={
          handoff.status === 'pending'
            ? 'clock-outline'
            : handoff.status === 'completed'
            ? 'check-circle'
            : 'close-circle'
        }
        size={48}
        color={
          handoff.status === 'pending'
            ? '#FF9800'
            : handoff.status === 'completed'
            ? '#4CAF50'
            : '#9E9E9E'
        }
      />
      <Text style={styles.errorTitle}>
        {handoff.status === 'pending'
          ? 'Awaiting Acceptance'
          : handoff.status === 'completed'
          ? 'Handoff Already Complete'
          : handoff.status === 'rejected'
          ? 'Handoff Declined'
          : 'Handoff Cancelled'}
      </Text>
      <Text style={styles.errorText}>
        {handoff.status === 'pending'
          ? `${handoff.newTreasurerName} has not yet accepted the handoff request.`
          : `This handoff has already been ${handoff.status}.`}
      </Text>
      <TouchableOpacity style={styles.backButton} onPress={onBack}>
        <Text style={styles.backButtonText}>Go Back</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#424242',
    marginTop: 16,
  },
  errorText: {
    fontSize: 14,
    color: '#757575',
    textAlign: 'center',
    marginTop: 8,
  },
  backButton: {
    marginTop: 24,
    paddingHorizontal: 24,
    paddingVertical: 12,
    backgroundColor: '#1976D2',
    borderRadius: 8,
  },
  backButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
