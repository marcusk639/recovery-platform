import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {useModalInsets} from '../../../hooks/useModalInsets';
import {BAN_DURATION_OPTIONS} from './reportDetailRules';
import {banModalStyles as styles} from './banModalStyles';

type Props = {
  visible: boolean;
  userName: string | undefined;
  selectedDays: number | undefined;
  onSelectDays: (days: number | undefined) => void;
  processing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Bottom sheet that picks a ban length and confirms the ban. */
export function BanDurationModal({
  visible,
  userName,
  selectedDays,
  onSelectDays,
  processing,
  onCancel,
  onConfirm,
}: Props) {
  const modalInsets = useModalInsets();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onCancel}>
      <View style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            modalInsets.bottom > 0 && {
              paddingBottom: 40 + modalInsets.bottom,
            },
          ]}>
          <Text style={styles.modalTitle}>Ban User</Text>
          <Text style={styles.modalSubtitle}>
            How long should {userName} be banned?
          </Text>

          <View style={styles.banDurationOptions}>
            {BAN_DURATION_OPTIONS.map(option => (
              <TouchableOpacity
                key={option.label}
                style={[
                  styles.banDurationOption,
                  selectedDays === option.days &&
                    styles.banDurationOptionSelected,
                ]}
                onPress={() => onSelectDays(option.days)}>
                <Text
                  style={[
                    styles.banDurationOptionText,
                    selectedDays === option.days &&
                      styles.banDurationOptionTextSelected,
                  ]}>
                  {option.label}
                </Text>
                {selectedDays === option.days && (
                  <Icon name="check" size={20} color="#F44336" />
                )}
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.modalActions}>
            <TouchableOpacity
              style={styles.modalCancelButton}
              onPress={onCancel}>
              <Text style={styles.modalCancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.modalConfirmButton}
              onPress={onConfirm}
              disabled={processing}>
              {processing ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={styles.modalConfirmButtonText}>Ban User</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
