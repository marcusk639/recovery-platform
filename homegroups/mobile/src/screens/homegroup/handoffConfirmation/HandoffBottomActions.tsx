import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {
  isCompleting: boolean;
  isCancelling: boolean;
  onCancel: () => void;
  onComplete: () => void;
};

/** Cancel and Complete Handoff; both are disabled while either runs. */
export function HandoffBottomActions({
  isCompleting,
  isCancelling,
  onCancel,
  onComplete,
}: Props) {
  return (
    <View style={styles.bottomActions}>
      <TouchableOpacity
        style={styles.cancelButton}
        onPress={onCancel}
        disabled={isCancelling || isCompleting}>
        {isCancelling ? (
          <ActivityIndicator color="#F44336" size="small" />
        ) : (
          <>
            <Icon name="close" size={20} color="#F44336" />
            <Text style={styles.cancelButtonText}>Cancel</Text>
          </>
        )}
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.completeButton, isCompleting && styles.buttonDisabled]}
        onPress={onComplete}
        disabled={isCompleting || isCancelling}>
        {isCompleting ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Icon name="check-all" size={20} color="#FFFFFF" />
            <Text style={styles.completeButtonText}>Complete Handoff</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bottomActions: {
    flexDirection: 'row',
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#F44336',
  },
  cancelButtonText: {
    color: '#F44336',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  completeButton: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#4CAF50',
    paddingVertical: 14,
    borderRadius: 8,
  },
  completeButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
  buttonDisabled: {
    backgroundColor: '#BDBDBD',
  },
});
