import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

import {useModalInsets} from '../../../hooks/useModalInsets';
import {AGENDA_TYPES} from './manageAgendaRules';
import {styles} from './styles';
import type {AgendaForm} from './useAgendaForm';

type Props = {
  form: AgendaForm;
  getMemberName: (userId: string) => string;
};

/** The add/edit bottom sheet: title, description, type, presenter, minutes. */
export function AgendaItemFormModal({form, getMemberName}: Props) {
  const modalInsets = useModalInsets();
  const {
    modalVisible,
    editingItem,
    title,
    setTitle,
    description,
    setDescription,
    type,
    setType,
    presenter,
    timeAllotted,
    setTimeAllotted,
    submitting,
    setShowPresenterPicker,
    closeModal,
    handleSubmit,
  } = form;

  return (
    <Modal
      visible={modalVisible}
      animationType="slide"
      transparent={true}
      onRequestClose={closeModal}>
      <KeyboardAvoidingView behavior="padding" style={styles.modalOverlay}>
        <View
          style={[
            styles.modalContent,
            modalInsets.bottom > 0 && {
              paddingBottom: 0 + modalInsets.bottom,
            },
          ]}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {editingItem ? 'Edit Agenda Item' : 'Add Agenda Item'}
            </Text>
            <TouchableOpacity onPress={closeModal} style={styles.closeButton}>
              <Icon name="close" size={24} color="#757575" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalBody}>
            <Text style={styles.inputLabel}>Title *</Text>
            <TextInput
              style={styles.textInput}
              value={title}
              onChangeText={setTitle}
              placeholder="Enter agenda item title"
              maxLength={100}
            />

            <Text style={styles.inputLabel}>Description</Text>
            <TextInput
              style={[styles.textInput, styles.textArea]}
              value={description}
              onChangeText={setDescription}
              placeholder="Enter description (optional)"
              multiline
              numberOfLines={3}
              textAlignVertical="top"
            />

            <Text style={styles.inputLabel}>Type *</Text>
            <View style={styles.typeContainer}>
              {AGENDA_TYPES.map(t => (
                <TouchableOpacity
                  key={t.value}
                  style={[
                    styles.typeOption,
                    type === t.value && styles.typeOptionSelected,
                  ]}
                  onPress={() => setType(t.value)}>
                  <Text
                    style={[
                      styles.typeOptionText,
                      type === t.value && styles.typeOptionTextSelected,
                    ]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.inputLabel}>Presenter *</Text>
            <TouchableOpacity
              style={styles.pickerButton}
              onPress={() => setShowPresenterPicker(true)}>
              <Text
                style={[
                  styles.pickerButtonText,
                  !presenter && styles.placeholder,
                ]}>
                {presenter ? getMemberName(presenter) : 'Select presenter...'}
              </Text>
              <Icon name="chevron-right" size={24} color="#BDBDBD" />
            </TouchableOpacity>

            <Text style={styles.inputLabel}>Time Allotted (minutes)</Text>
            <TextInput
              style={styles.textInput}
              value={timeAllotted}
              onChangeText={setTimeAllotted}
              placeholder="e.g., 10"
              keyboardType="numeric"
              maxLength={3}
            />

            <TouchableOpacity
              style={[
                styles.submitButton,
                submitting && styles.submitButtonDisabled,
              ]}
              onPress={handleSubmit}
              disabled={submitting}>
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.submitButtonText}>
                  {editingItem ? 'Save Changes' : 'Add Item'}
                </Text>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
