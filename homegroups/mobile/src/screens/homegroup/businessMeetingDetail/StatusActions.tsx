import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {BusinessMeeting} from '../../../types/domain/business-meeting';
import {shared} from './styles';

type Props = {
  status: BusinessMeeting['status'];
  onChangeStatus: (status: BusinessMeeting['status']) => void;
  onCancel: () => void;
};

/** Start, complete and cancel buttons for the meeting's current status. */
export function StatusActions({status, onChangeStatus, onCancel}: Props) {
  return (
    <View style={styles.actionsSection}>
      <Text style={shared.sectionTitle}>Meeting Actions</Text>
      <View style={styles.actionButtons}>
        {status === 'scheduled' && (
          <TouchableOpacity
            style={[styles.actionButton, styles.startButton]}
            onPress={() => onChangeStatus('in_progress')}>
            <Icon name="play" size={20} color="#FFFFFF" />
            <Text style={styles.actionButtonText}>Start Meeting</Text>
          </TouchableOpacity>
        )}
        {status === 'in_progress' && (
          <TouchableOpacity
            style={[styles.actionButton, styles.completeButton]}
            onPress={() => onChangeStatus('completed')}>
            <Icon name="check" size={20} color="#FFFFFF" />
            <Text style={styles.actionButtonText}>Complete Meeting</Text>
          </TouchableOpacity>
        )}
        {status !== 'completed' && (
          <TouchableOpacity
            style={[styles.actionButton, styles.cancelButton]}
            onPress={onCancel}>
            <Icon name="cancel" size={20} color="#FFFFFF" />
            <Text style={styles.actionButtonText}>Cancel Meeting</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  actionsSection: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    marginBottom: 12,
  },
  actionButtons: {
    marginTop: 12,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    marginBottom: 8,
  },
  startButton: {
    backgroundColor: '#FF9800',
  },
  completeButton: {
    backgroundColor: '#4CAF50',
  },
  cancelButton: {
    backgroundColor: '#F44336',
  },
  actionButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
    marginLeft: 8,
  },
});
