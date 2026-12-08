import React from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type {PrudentReserveEditor} from './usePrudentReserveEditor';

type Props = {editor: PrudentReserveEditor};

export function PrudentReserveModal({editor}: Props) {
  const {saving} = editor;
  return (
    <Modal
      visible={editor.visible}
      transparent={true}
      animationType="fade"
      onRequestClose={editor.close}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Edit Prudent Reserve</Text>
          <Text style={styles.modalDescription}>
            Set your group's prudent reserve goal. Most groups use $200-$2,000
            (typically 2-3 months of expenses).
          </Text>
          <View style={styles.reserveInputContainer}>
            <Text style={styles.currencySymbol}>$</Text>
            <TextInput
              style={styles.reserveInput}
              value={editor.input}
              onChangeText={editor.setInput}
              keyboardType="decimal-pad"
              placeholder="600"
              testID="prudent-reserve-input"
            />
          </View>
          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={styles.modalCancelButton}
              onPress={editor.close}
              disabled={saving}>
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modalSaveButton,
                saving && styles.modalSaveButtonDisabled,
              ]}
              onPress={editor.save}
              disabled={saving}
              testID="save-prudent-reserve-button">
              {saving ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.modalSaveText}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 20,
    width: '100%',
    maxWidth: 340,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#212121',
    marginBottom: 8,
    textAlign: 'center',
  },
  modalDescription: {
    fontSize: 14,
    color: '#757575',
    lineHeight: 20,
    marginBottom: 16,
    textAlign: 'center',
  },
  reserveInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    paddingHorizontal: 12,
    marginBottom: 20,
  },
  currencySymbol: {
    fontSize: 18,
    color: '#424242',
    marginRight: 4,
  },
  reserveInput: {
    flex: 1,
    fontSize: 18,
    color: '#212121',
    paddingVertical: 12,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  modalCancelButton: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginRight: 12,
  },
  modalCancelText: {
    color: '#757575',
    fontWeight: '600',
    fontSize: 16,
  },
  modalSaveButton: {
    backgroundColor: '#2196F3',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 24,
    minWidth: 80,
    alignItems: 'center',
  },
  modalSaveButtonDisabled: {
    backgroundColor: '#BDBDBD',
  },
  modalSaveText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 16,
  },
});
