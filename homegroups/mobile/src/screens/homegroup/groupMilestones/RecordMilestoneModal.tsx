import React from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {getDaysLabel, MILESTONE_THRESHOLDS} from './groupMilestonesRules';
import {modalStyles as styles} from './modalStyles';
import type {useRecordMilestone} from './useRecordMilestone';

interface Props {
  form: ReturnType<typeof useRecordMilestone>;
}

/** The admin's record-chip form: member, milestone, sobriety date and notes. */
const RecordMilestoneModal: React.FC<Props> = ({form}) => {
  const {
    recordModalVisible,
    selectedMember,
    selectedDays,
    setSelectedDays,
    sobrietyDateInput,
    setSobrietyDateInput,
    notesInput,
    setNotesInput,
    recording,
    handleRecordMilestone,
    closeRecordModal,
  } = form;

  return (
    <Modal
      visible={recordModalVisible}
      animationType="slide"
      transparent
      onRequestClose={() => closeRecordModal()}
      testID="record-milestone-modal">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>Record Milestone Chip</Text>

          {/* Member selector - simplified: show current member or note */}
          {selectedMember && (
            <View style={styles.modalMemberRow}>
              <Icon name="account" size={20} color="#2196F3" />
              <Text style={styles.modalMemberName}>
                {selectedMember.displayName}
              </Text>
            </View>
          )}

          {/* Milestone days picker */}
          <Text style={styles.modalLabel}>Milestone</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.thresholdScroll}>
            {MILESTONE_THRESHOLDS.map(threshold => (
              <TouchableOpacity
                key={threshold}
                style={[
                  styles.thresholdChip,
                  selectedDays === threshold && styles.thresholdChipSelected,
                ]}
                onPress={() => setSelectedDays(threshold)}>
                <Text
                  style={[
                    styles.thresholdChipText,
                    selectedDays === threshold &&
                      styles.thresholdChipTextSelected,
                  ]}>
                  {getDaysLabel(threshold)}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* Sobriety date (required for first chip) */}
          <Text style={styles.modalLabel}>
            Sobriety Date{' '}
            <Text style={styles.modalLabelHint}>(YYYY-MM-DD)</Text>
          </Text>
          <TextInput
            style={styles.modalInput}
            value={sobrietyDateInput}
            onChangeText={setSobrietyDateInput}
            placeholder="e.g. 2021-03-15"
            placeholderTextColor="#BDBDBD"
            testID="sobriety-date-input"
          />

          {/* Optional notes */}
          <Text style={styles.modalLabel}>Notes (optional)</Text>
          <TextInput
            style={[styles.modalInput, styles.notesInput]}
            value={notesInput}
            onChangeText={setNotesInput}
            placeholder="Any notes about the chip ceremony..."
            placeholderTextColor="#BDBDBD"
            multiline
            numberOfLines={3}
            testID="notes-input"
          />

          {/* Buttons */}
          <View style={styles.modalButtons}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={() => closeRecordModal()}
              disabled={recording}>
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.submitButton,
                recording && styles.submitButtonDisabled,
              ]}
              onPress={handleRecordMilestone}
              disabled={recording}
              testID="record-milestone-submit">
              {recording ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.submitButtonText}>Record Chip</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

export default RecordMilestoneModal;
