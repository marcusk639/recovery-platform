import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  TextInput,
  KeyboardAvoidingView,
} from 'react-native';
import {useModalInsets} from '../../../hooks/useModalInsets';
import type {RemovalTarget} from './useAdminRemoval';
import {styles} from './styles';

type Props = {
  removalTarget: RemovalTarget | null;
  removalReason: string;
  setRemovalReason: (reason: string) => void;
  initiating: boolean;
  closeRemoval: () => void;
  startVote: () => Promise<void>;
};

/** Admin Removal Initiation Modal: a bottom sheet asking for the reason. */
export function RemovalRequestModal({
  removalTarget,
  removalReason,
  setRemovalReason,
  initiating,
  closeRemoval,
  startVote,
}: Props) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={!!removalTarget}
      transparent
      animationType="slide"
      onRequestClose={closeRemoval}>
      <KeyboardAvoidingView behavior="padding" style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            modalInsets.bottom > 0 && {
              paddingBottom: 24 + modalInsets.bottom,
            },
          ]}>
          <Text style={styles.modalTitle}>
            Request Removal: {removalTarget?.name}
          </Text>
          <Text style={styles.modalSubtitle}>
            A 7-day vote requiring 2/3 majority will be opened for the group.
          </Text>
          <TextInput
            style={styles.reasonInput}
            placeholder="Reason for removal (required)"
            value={removalReason}
            onChangeText={setRemovalReason}
            multiline
            maxLength={300}
          />
          <View style={styles.modalActions}>
            <TouchableOpacity style={styles.cancelBtn} onPress={closeRemoval}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.confirmBtn,
                (initiating || !removalReason.trim()) && styles.disabledBtn,
              ]}
              disabled={initiating || !removalReason.trim()}
              onPress={startVote}>
              <Text style={styles.confirmBtnText}>
                {initiating ? 'Initiating...' : 'Start Vote'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
