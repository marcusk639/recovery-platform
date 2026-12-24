import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {styles} from './styles';

type Props = {
  /** Remove is offered only for content, never for a reported profile. */
  canRemoveContent: boolean;
  disabled: boolean;
  onDismiss: () => void;
  onWarn: () => void;
  onRemove: () => void;
  onBan: () => void;
};

/** The bar of moderation buttons shown under a pending report. */
export function ModerationActions({
  canRemoveContent,
  disabled,
  onDismiss,
  onWarn,
  onRemove,
  onBan,
}: Props) {
  return (
    <View style={styles.actionsContainer}>
      <TouchableOpacity
        style={[styles.actionButton, styles.dismissButton]}
        onPress={onDismiss}
        disabled={disabled}>
        <Icon name="close" size={20} color="#757575" />
        <Text style={styles.dismissButtonText}>Dismiss</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.actionButton, styles.warnButton]}
        onPress={onWarn}
        disabled={disabled}>
        <Icon name="alert" size={20} color="#FF9800" />
        <Text style={styles.warnButtonText}>Warn</Text>
      </TouchableOpacity>

      {canRemoveContent && (
        <TouchableOpacity
          style={[styles.actionButton, styles.removeButton]}
          onPress={onRemove}
          disabled={disabled}>
          <Icon name="delete" size={20} color="#F44336" />
          <Text style={styles.removeButtonText}>Remove</Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[styles.actionButton, styles.banButton]}
        onPress={onBan}
        disabled={disabled}>
        <Icon name="account-cancel" size={20} color="#fff" />
        <Text style={styles.banButtonText}>Ban</Text>
      </TouchableOpacity>
    </View>
  );
}
