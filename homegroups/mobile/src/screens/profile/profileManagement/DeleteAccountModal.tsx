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
import {getAuth} from '@react-native-firebase/auth';
import {AccountDeletion} from './useAccountDeletion';

/** Asks for the account email before deleting the account. */
export function DeleteAccountModal({deletion}: {deletion: AccountDeletion}) {
  const {visible, email, setEmail, deleting, closeModal, requestClose} =
    deletion;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={requestClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <Text style={styles.modalTitle}>Delete Account</Text>
          <Text style={styles.modalDescription}>
            This action is permanent and cannot be undone. All your data will be
            deleted, including:
          </Text>
          <View style={styles.modalList}>
            <Text style={styles.modalListItem}>
              • Your profile and settings
            </Text>
            <Text style={styles.modalListItem}>• All group memberships</Text>
            <Text style={styles.modalListItem}>• Direct messages</Text>
            <Text style={styles.modalListItem}>
              • Sponsorship relationships
            </Text>
          </View>
          <Text style={styles.modalDescription}>
            To confirm, please enter your email address:
          </Text>
          <Text style={styles.modalEmailHint}>
            {getAuth().currentUser?.email}
          </Text>
          <TextInput
            style={styles.modalInput}
            placeholder="Enter your email to confirm"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            editable={!deleting}
          />
          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={styles.modalCancelButton}
              onPress={closeModal}
              disabled={deleting}>
              <Text style={styles.modalCancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.modalDeleteButton,
                (!email || deleting) && styles.modalDeleteButtonDisabled,
              ]}
              onPress={deletion.deleteAccount}
              disabled={!email || deleting}>
              {deleting ? (
                <ActivityIndicator color="#FFFFFF" size="small" />
              ) : (
                <Text style={styles.modalDeleteButtonText}>
                  Delete My Account
                </Text>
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
  modalContainer: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    width: '100%',
    maxWidth: 400,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 4},
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#F44336',
    textAlign: 'center',
    marginBottom: 16,
  },
  modalDescription: {
    fontSize: 14,
    color: '#616161',
    lineHeight: 20,
    marginBottom: 12,
  },
  modalList: {
    marginBottom: 16,
    paddingLeft: 8,
  },
  modalListItem: {
    fontSize: 14,
    color: '#757575',
    lineHeight: 22,
  },
  modalEmailHint: {
    fontSize: 14,
    color: '#2196F3',
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 12,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    color: '#212121',
    marginBottom: 20,
  },
  modalButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  modalCancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: '#F5F5F5',
    alignItems: 'center',
  },
  modalCancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#757575',
  },
  modalDeleteButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 8,
    backgroundColor: '#F44336',
    alignItems: 'center',
  },
  modalDeleteButtonDisabled: {
    backgroundColor: '#FFCDD2',
  },
  modalDeleteButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
