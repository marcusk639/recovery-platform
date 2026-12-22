import React from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import type {HomeGroup} from '../../../types';
import type {MultiGroupAnnouncement} from './useMultiGroupAnnouncement';
import {plural} from './announcementRules';
import {ModalShell} from './ModalShell';
import {modal} from './styles';

type Props = {
  post: MultiGroupAnnouncement;
  currentGroupName: string | undefined;
  otherGroups: HomeGroup[];
};

export function MultiGroupAnnouncementModal({
  post,
  currentGroupName,
  otherGroups,
}: Props) {
  const count = post.selectedGroupIds.length;
  return (
    <ModalShell
      visible={post.visible}
      title="Post to Multiple Groups"
      onClose={post.close}>
      <ScrollView style={modal.modalBody}>
        <Text style={modal.inputLabel}>Title</Text>
        <TextInput
          style={modal.titleInput}
          value={post.title}
          onChangeText={post.setTitle}
          placeholder="Enter announcement title"
          maxLength={100}
        />

        <Text style={modal.inputLabel}>Content</Text>
        <TextInput
          style={modal.contentInput}
          value={post.content}
          onChangeText={post.setContent}
          placeholder="Enter announcement details..."
          multiline
          numberOfLines={6}
          textAlignVertical="top"
          maxLength={2000}
        />

        <Text style={modal.inputLabel}>Post To</Text>
        <Text style={modal.helperText}>
          Select which of your groups should receive this announcement.
        </Text>

        <GroupPicker
          currentGroupName={currentGroupName}
          otherGroups={otherGroups}
          selectedGroupIds={post.selectedGroupIds}
          onToggle={post.toggleGroup}
        />

        <TouchableOpacity
          style={[
            modal.submitButton,
            !post.canSubmit && modal.submitButtonDisabled,
          ]}
          onPress={post.submit}
          disabled={!post.canSubmit}>
          {post.submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={modal.submitButtonText}>
              Post to {count} Group
              {plural(count)}
            </Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </ModalShell>
  );
}

type PickerProps = {
  currentGroupName: string | undefined;
  otherGroups: HomeGroup[];
  selectedGroupIds: string[];
  onToggle: (groupId: string) => void;
};

/** The fixed current-group row followed by a toggle row per other group. */
function GroupPicker({
  currentGroupName,
  otherGroups,
  selectedGroupIds,
  onToggle,
}: PickerProps) {
  return (
    <>
      {/* Current group — always selected and non-removable */}
      <TouchableOpacity
        style={[styles.groupCheckRow, styles.groupCheckRowSelected]}
        disabled={true}>
        <View style={[styles.groupCheckbox, styles.groupCheckboxActive]}>
          <Icon name="check" size={14} color="#FFFFFF" />
        </View>
        <View style={styles.groupCheckInfo}>
          <Text style={styles.groupCheckName}>
            {currentGroupName ?? 'Current Group'}
          </Text>
          <Text style={styles.groupCheckCurrent}>Current group</Text>
        </View>
      </TouchableOpacity>

      {otherGroups.map(g => (
        <GroupCheckRow
          key={g.id}
          group={g}
          selected={selectedGroupIds.includes(g.id!)}
          onToggle={() => onToggle(g.id!)}
        />
      ))}
    </>
  );
}

type RowProps = {group: HomeGroup; selected: boolean; onToggle: () => void};

function GroupCheckRow({group, selected, onToggle}: RowProps) {
  return (
    <TouchableOpacity
      style={[styles.groupCheckRow, selected && styles.groupCheckRowSelected]}
      onPress={onToggle}>
      <View
        style={[styles.groupCheckbox, selected && styles.groupCheckboxActive]}>
        {selected && <Icon name="check" size={14} color="#FFFFFF" />}
      </View>
      <Text style={styles.groupCheckName}>{group.name}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  groupCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  groupCheckRowSelected: {
    backgroundColor: '#F0F7FF',
    borderRadius: 6,
  },
  groupCheckbox: {
    width: 22,
    height: 22,
    borderWidth: 1.5,
    borderColor: '#BDBDBD',
    borderRadius: 4,
    marginRight: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  groupCheckboxActive: {
    backgroundColor: '#2196F3',
    borderColor: '#2196F3',
  },
  groupCheckInfo: {
    flex: 1,
  },
  groupCheckName: {
    fontSize: 15,
    color: '#212121',
    fontWeight: '500',
  },
  groupCheckCurrent: {
    fontSize: 12,
    color: '#757575',
    marginTop: 1,
  },
});
