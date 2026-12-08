import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type {CreateAnnouncementForm} from './useCreateAnnouncementForm';
import {ModalShell} from './ModalShell';
import {ScheduleFields} from './ScheduleFields';
import {modal} from './styles';

type Props = {form: CreateAnnouncementForm};

export function CreateAnnouncementModal({form}: Props) {
  return (
    <ModalShell
      visible={form.visible}
      title="Create Announcement"
      onClose={form.close}>
      <View style={modal.modalBody}>
        <Text style={modal.inputLabel}>Title</Text>
        <TextInput
          style={modal.titleInput}
          value={form.title}
          onChangeText={form.setTitle}
          placeholder="Enter announcement title"
          maxLength={100}
          testID="announcement-title-input"
        />

        <Text style={modal.inputLabel}>Content</Text>
        <TextInput
          style={modal.contentInput}
          value={form.content}
          onChangeText={form.setContent}
          placeholder="Enter announcement details..."
          multiline
          numberOfLines={8}
          textAlignVertical="top"
          maxLength={2000}
          testID="announcement-content-input"
        />

        <TouchableOpacity
          style={styles.pinnedCheckbox}
          onPress={form.togglePinned}>
          <View
            style={[styles.checkbox, form.isPinned && modal.checkboxActive]}>
            {form.isPinned && <Text style={modal.checkmark}>✓</Text>}
          </View>
          <Text style={styles.checkboxLabel}>Pin this announcement</Text>
        </TouchableOpacity>

        <Text style={modal.helperText}>
          Pinned announcements will appear at the top of the list. Only 3
          announcements can be pinned at a time.
        </Text>

        <ScheduleFields form={form} />

        <TouchableOpacity
          style={modal.submitButton}
          onPress={form.submit}
          disabled={form.submitting}
          testID="announcement-submit-button">
          {form.submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={modal.submitButtonText}>
              {form.isScheduled ? 'Schedule Announcement' : 'Post Announcement'}
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </ModalShell>
  );
}

const styles = StyleSheet.create({
  pinnedCheckbox: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderWidth: 1,
    borderColor: '#BDBDBD',
    borderRadius: 4,
    marginRight: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  checkboxLabel: {
    fontSize: 16,
    color: '#424242',
  },
});
