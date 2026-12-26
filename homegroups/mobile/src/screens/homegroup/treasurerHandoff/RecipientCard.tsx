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
import type {PendingHandoff} from './treasurerHandoffRules';

interface Props {
  pendingHandoff: PendingHandoff;
  isSubmitting: boolean;
  onDecline: () => void;
  onAccept: () => void;
}

/** The handoff offer shown to its recipient, with Decline and Accept Role. */
export function RecipientCard({
  pendingHandoff,
  isSubmitting,
  onDecline,
  onAccept,
}: Props) {
  return (
    <View style={shared.pendingCard}>
      <Icon name="account-switch" size={64} color="#FF9800" />
      <Text style={shared.pendingTitle}>Treasurer Role Transfer</Text>
      <Text style={shared.pendingDescription}>
        {pendingHandoff.fromUserName} wants to transfer the treasurer role to
        you.
      </Text>

      {pendingHandoff.message && (
        <View style={styles.messageBox}>
          <Icon name="message-text" size={20} color="#757575" />
          <Text style={styles.messageText}>{pendingHandoff.message}</Text>
        </View>
      )}

      <View style={styles.responsibilityBox}>
        <Text style={styles.responsibilityTitle}>
          Treasurer Responsibilities:
        </Text>
        <Text style={styles.responsibilityItem}>
          • Manage group income and expenses
        </Text>
        <Text style={styles.responsibilityItem}>
          • Record all financial transactions
        </Text>
        <Text style={styles.responsibilityItem}>
          • Generate financial reports for business meetings
        </Text>
        <Text style={styles.responsibilityItem}>
          • Maintain the prudent reserve
        </Text>
      </View>

      <View style={styles.actionButtons}>
        <TouchableOpacity
          style={[styles.actionButton, styles.declineButton]}
          onPress={onDecline}
          disabled={isSubmitting}>
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#C62828" />
          ) : (
            <>
              <Icon name="close" size={20} color="#C62828" />
              <Text style={styles.declineButtonText}>Decline</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, styles.acceptButton]}
          onPress={onAccept}
          disabled={isSubmitting}>
          {isSubmitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Icon name="check" size={20} color="#FFFFFF" />
              <Text style={styles.acceptButtonText}>Accept Role</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  messageBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F5F5F5',
    padding: 12,
    borderRadius: 8,
    marginTop: 16,
    width: '100%',
    gap: 8,
  },
  messageText: {
    flex: 1,
    fontSize: 14,
    color: '#424242',
    fontStyle: 'italic',
  },
  responsibilityBox: {
    backgroundColor: '#FFF3E0',
    padding: 16,
    borderRadius: 8,
    marginTop: 20,
    width: '100%',
  },
  responsibilityTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#E65100',
    marginBottom: 8,
  },
  responsibilityItem: {
    fontSize: 13,
    color: '#424242',
    marginTop: 4,
  },
  actionButtons: {
    flexDirection: 'row',
    marginTop: 24,
    gap: 12,
    width: '100%',
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 14,
    borderRadius: 8,
    gap: 6,
  },
  declineButton: {
    backgroundColor: '#FFEBEE',
    borderWidth: 1,
    borderColor: '#FFCDD2',
  },
  declineButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#C62828',
  },
  acceptButton: {
    backgroundColor: '#4CAF50',
  },
  acceptButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
