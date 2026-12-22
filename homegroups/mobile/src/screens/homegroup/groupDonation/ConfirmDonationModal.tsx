import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useModalInsets} from '../../../hooks/useModalInsets';
import type {ExternalDonationConfirmation} from './useExternalDonationConfirmation';

type Props = {
  groupName: string;
  confirmation: ExternalDonationConfirmation;
};

/** Asks how much was sent through a payment link, to record it. */
export function ConfirmDonationModal({groupName, confirmation: c}: Props) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={c.visible}
      animationType="slide"
      transparent={true}
      onRequestClose={c.skip}>
      <KeyboardAvoidingView behavior="padding" style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            modalInsets.bottom > 0 && {
              paddingBottom: 24 + modalInsets.bottom,
            },
          ]}>
          <View style={styles.modalHeader}>
            <Icon name="check-circle-outline" size={48} color="#4CAF50" />
            <Text style={styles.modalTitle}>
              Did you complete your donation?
            </Text>
            <Text style={styles.modalSubtitle}>
              {c.method ? `Via ${c.method} to ${groupName}` : `To ${groupName}`}
            </Text>
          </View>

          <Text style={styles.modalLabel}>How much did you donate?</Text>
          <View style={styles.modalAmountContainer}>
            <Text style={styles.modalCurrencySymbol}>$</Text>
            <TextInput
              style={styles.modalAmountInput}
              placeholder="0"
              value={c.amount}
              onChangeText={c.setAmount}
              keyboardType="decimal-pad"
              autoFocus={true}
              testID="confirmation-amount-input"
            />
          </View>

          <AnonymousToggle confirmation={c} />

          <View style={styles.modalNote}>
            <Icon name="information-outline" size={16} color="#757575" />
            <Text style={styles.modalNoteText}>
              This will be recorded in the group's treasury as a self-reported
              donation.
            </Text>
          </View>

          <ModalButtons confirmation={c} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function AnonymousToggle({confirmation: c}: Pick<Props, 'confirmation'>) {
  return (
    <TouchableOpacity
      style={styles.anonymousToggle}
      onPress={c.toggleAnonymous}
      activeOpacity={0.7}>
      <View style={[styles.checkbox, c.isAnonymous && styles.checkboxChecked]}>
        {c.isAnonymous && <Icon name="check" size={14} color="#FFFFFF" />}
      </View>
      <View style={styles.anonymousToggleContent}>
        <Text style={styles.anonymousToggleLabel}>
          Make my donation anonymous
        </Text>
        <Text style={styles.anonymousToggleHint}>
          {c.isAnonymous
            ? 'Your name will not be shown'
            : 'Your name will appear in the treasury'}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

function ModalButtons({confirmation: c}: Pick<Props, 'confirmation'>) {
  const confirmDisabled = !c.amount || c.saving;
  return (
    <View style={styles.modalButtons}>
      <TouchableOpacity
        style={styles.modalSkipButton}
        onPress={c.skip}
        disabled={c.saving}>
        <Text style={styles.modalSkipButtonText}>Skip</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[
          styles.modalConfirmButton,
          confirmDisabled && styles.modalConfirmButtonDisabled,
        ]}
        onPress={c.confirm}
        disabled={confirmDisabled}>
        {c.saving ? (
          <ActivityIndicator color="#FFFFFF" size="small" />
        ) : (
          <>
            <Icon name="check" size={18} color="#FFFFFF" />
            <Text style={styles.modalConfirmButtonText}>Yes, Record It</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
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
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 24,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
  },
  modalHeader: {
    alignItems: 'center',
    marginBottom: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#212121',
    marginTop: 12,
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#757575',
    marginTop: 4,
    textAlign: 'center',
  },
  modalLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: '#424242',
    marginBottom: 8,
  },
  modalAmountContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
    borderRadius: 12,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  modalCurrencySymbol: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#757575',
    marginRight: 8,
  },
  modalAmountInput: {
    flex: 1,
    fontSize: 36,
    fontWeight: 'bold',
    color: '#212121',
    paddingVertical: 16,
  },
  anonymousToggle: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#FAFAFA',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#BDBDBD',
    marginRight: 12,
    marginTop: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxChecked: {
    backgroundColor: '#4CAF50',
    borderColor: '#4CAF50',
  },
  anonymousToggleContent: {
    flex: 1,
  },
  anonymousToggleLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#212121',
    marginBottom: 2,
  },
  anonymousToggleHint: {
    fontSize: 13,
    color: '#757575',
  },
  modalNote: {
    flexDirection: 'row',
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    padding: 12,
    marginBottom: 24,
    alignItems: 'flex-start',
  },
  modalNoteText: {
    flex: 1,
    fontSize: 13,
    color: '#757575',
    marginLeft: 8,
    lineHeight: 18,
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  modalSkipButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    backgroundColor: '#F5F5F5',
  },
  modalSkipButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#757575',
  },
  modalConfirmButton: {
    flex: 2,
    flexDirection: 'row',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#4CAF50',
    gap: 8,
  },
  modalConfirmButtonDisabled: {
    backgroundColor: '#BDBDBD',
  },
  modalConfirmButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
