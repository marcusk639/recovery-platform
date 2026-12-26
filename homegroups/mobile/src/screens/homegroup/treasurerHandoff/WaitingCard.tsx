import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import {styles as shared} from './styles';

interface Props {
  toUserName: string;
  isSubmitting: boolean;
  onCancel: () => void;
}

/** The initiator's view while the recipient has not answered yet. */
export function WaitingCard({toUserName, isSubmitting, onCancel}: Props) {
  return (
    <View style={shared.pendingCard}>
      <Icon name="clock-outline" size={64} color="#FF9800" />
      <Text style={shared.pendingTitle}>Transfer Pending</Text>
      <Text style={shared.pendingDescription}>
        Waiting for {toUserName} to accept the treasurer role.
      </Text>

      <View style={styles.pendingStatus}>
        <ActivityIndicator size="small" color="#FF9800" />
        <Text style={styles.pendingStatusText}>Awaiting response...</Text>
      </View>

      <TouchableOpacity
        style={[styles.cancelTransferButton]}
        onPress={onCancel}
        disabled={isSubmitting}>
        {isSubmitting ? (
          <ActivityIndicator size="small" color="#C62828" />
        ) : (
          <Text style={styles.cancelTransferButtonText}>Cancel Transfer</Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  pendingStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    gap: 8,
  },
  pendingStatusText: {
    fontSize: 14,
    color: '#FF9800',
    fontWeight: '500',
  },
  cancelTransferButton: {
    marginTop: 24,
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#C62828',
  },
  cancelTransferButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#C62828',
  },
});
