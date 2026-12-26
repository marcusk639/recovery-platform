import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import UserImage from '../../../components/UserImage';
import {SponsorListItem, SponsorViewMode} from './groupSponsorsRules';
import {styles} from './styles';

type Props = {
  visible: boolean;
  selectedSponsor: SponsorListItem | null;
  viewMode: SponsorViewMode;
  requestMessage: string;
  onChangeMessage: (text: string) => void;
  submitting: boolean;
  onClose: () => void;
  onSubmit: () => void;
};

/** The Request Sponsorship dialog: the sponsor, a message, Cancel and Send. */
export default function RequestSponsorshipModal({
  visible,
  selectedSponsor,
  viewMode,
  requestMessage,
  onChangeMessage,
  submitting,
  onClose,
  onSubmit,
}: Props) {
  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Request Sponsorship</Text>

          {selectedSponsor && (
            <View style={styles.modalSponsorInfo}>
              <UserImage
                photoUrl={selectedSponsor.photoUrl}
                displayName={selectedSponsor.name}
                style={styles.modalProfileImage}
              />
              <Text style={styles.modalSponsorName}>
                {selectedSponsor.name}
              </Text>
              {viewMode === 'my_groups' && selectedSponsor._groupName && (
                <Text style={styles.modalGroupName}>
                  from {selectedSponsor._groupName}
                </Text>
              )}
            </View>
          )}

          <Text style={styles.modalDescription}>
            Write a message introducing yourself and explaining why you'd like
            this person to be your sponsor.
          </Text>

          <TextInput
            style={styles.messageInput}
            multiline
            numberOfLines={4}
            placeholder="Share a bit about yourself and your recovery journey..."
            value={requestMessage}
            onChangeText={onChangeMessage}
            textAlignVertical="top"
          />

          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={onClose}
              disabled={submitting}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.submitButton,
                (!requestMessage.trim() || submitting) &&
                  styles.submitButtonDisabled,
              ]}
              onPress={onSubmit}
              disabled={!requestMessage.trim() || submitting}>
              {submitting ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.submitButtonText}>Send Request</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
