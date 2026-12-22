import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {
  onTransferRole: () => void;
  onViewHistory: () => void;
};

/** Transfer Role and Handoff History, for the Treasurer position holder. */
export function TreasurerHandoffActions({
  onTransferRole,
  onViewHistory,
}: Props) {
  return (
    <View style={styles.treasurerActionsSection}>
      <TouchableOpacity
        style={styles.handoffButton}
        onPress={onTransferRole}
        testID="treasury-initiate-handoff-button">
        <Icon name="account-switch" size={20} color="#1976D2" />
        <Text style={styles.handoffButtonText}>Transfer Role</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={styles.historyButton}
        onPress={onViewHistory}
        testID="view-handoff-history-button">
        <Icon name="clipboard-text-clock" size={20} color="#757575" />
        <Text style={styles.historyButtonText}>Handoff History</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  treasurerActionsSection: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 16,
    gap: 12,
  },
  handoffButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E3F2FD',
    padding: 12,
    borderRadius: 8,
  },
  handoffButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1976D2',
    marginLeft: 8,
  },
  historyButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
  },
  historyButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#757575',
    marginLeft: 8,
  },
});
