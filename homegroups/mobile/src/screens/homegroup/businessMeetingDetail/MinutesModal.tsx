import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useModalInsets} from '../../../hooks/useModalInsets';
import type {MinutesEditor} from './useMinutesEditor';

/** Bottom sheet for typing and saving the free-text minutes. */
export function MinutesModal({editor}: {editor: MinutesEditor}) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={editor.visible}
      animationType="slide"
      transparent={true}
      onRequestClose={editor.close}>
      <KeyboardAvoidingView behavior="padding" style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            modalInsets.bottom > 0 && {paddingBottom: 16 + modalInsets.bottom},
          ]}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Meeting Minutes</Text>
            <TouchableOpacity onPress={editor.close} style={styles.closeButton}>
              <Icon name="close" size={24} color="#757575" />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.minutesInput}
            value={editor.text}
            onChangeText={editor.setText}
            multiline
            placeholder="Enter meeting minutes..."
            textAlignVertical="top"
          />
          <TouchableOpacity
            style={styles.saveButton}
            onPress={editor.save}
            disabled={editor.saving}>
            {editor.saving ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.saveButtonText}>Save Minutes</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: 16,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#212121',
  },
  closeButton: {
    padding: 4,
  },
  minutesInput: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 12,
    fontSize: 14,
    minHeight: 200,
    marginBottom: 16,
  },
  saveButton: {
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 32,
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
