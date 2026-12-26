import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import type {Member} from './treasurerHandoffRules';

interface Props {
  selectedMember: Member;
  message: string;
  onChangeMessage: (text: string) => void;
  isSubmitting: boolean;
  onInitiate: () => void;
}

/** The chosen member, an optional message and the Initiate Transfer button. */
export function SelectionFooter({
  selectedMember,
  message,
  onChangeMessage,
  isSubmitting,
  onInitiate,
}: Props) {
  return (
    <View style={styles.selectionFooter}>
      <Text style={styles.selectedText}>
        Transfer to: {selectedMember.displayName}
      </Text>

      <TextInput
        style={styles.messageInput}
        placeholder="Add a message (optional)"
        value={message}
        onChangeText={onChangeMessage}
        multiline
        maxLength={200}
        placeholderTextColor="#9E9E9E"
      />

      <TouchableOpacity
        style={[
          styles.initiateButton,
          isSubmitting && styles.initiateButtonDisabled,
        ]}
        onPress={onInitiate}
        disabled={isSubmitting}>
        {isSubmitting ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <>
            <Icon name="send" size={20} color="#FFFFFF" />
            <Text style={styles.initiateButtonText}>Initiate Transfer</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  selectionFooter: {
    backgroundColor: '#FFFFFF',
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: '#E0E0E0',
  },
  selectedText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 12,
  },
  messageInput: {
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    color: '#212121',
    minHeight: 60,
    maxHeight: 100,
    marginBottom: 12,
    textAlignVertical: 'top',
  },
  initiateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF9800',
    padding: 14,
    borderRadius: 8,
    gap: 8,
  },
  initiateButtonDisabled: {
    backgroundColor: '#FFCC80',
  },
  initiateButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
