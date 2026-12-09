import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {formatPhoneNumber, formatSobrietyDateForDisplay} from './profileRules';
import {styles as shared} from './styles';

type SectionProps = {
  title: string;
  editing: boolean;
  onToggle: () => void;
  value: string;
  children: React.ReactNode;
};

/** A titled field with an Edit/Cancel toggle; the editor replaces the value. */
function EditableSection({
  title,
  editing,
  onToggle,
  value,
  children,
}: SectionProps) {
  return (
    <View style={shared.section}>
      <View style={shared.sectionHeader}>
        <Text style={shared.sectionTitle}>{title}</Text>
        <TouchableOpacity onPress={onToggle} style={shared.editButton}>
          <Text style={shared.editButtonText}>
            {editing ? 'Cancel' : 'Edit'}
          </Text>
        </TouchableOpacity>
      </View>
      {editing ? (
        <View style={shared.editContainer}>{children}</View>
      ) : (
        <Text style={shared.fieldValue}>{value}</Text>
      )}
    </View>
  );
}

function SaveButton({
  onPress,
  saving,
}: {
  onPress: () => void;
  saving?: boolean;
}) {
  return (
    <TouchableOpacity
      style={shared.saveButton}
      onPress={onPress}
      disabled={saving}>
      {saving ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <Text style={shared.saveButtonText}>Save</Text>
      )}
    </TouchableOpacity>
  );
}

type TextFieldProps = {
  editing: boolean;
  onToggle: () => void;
  stored: string | null | undefined;
  draft: string;
  onChangeDraft: (value: string) => void;
  onSave: () => void;
  saving?: boolean;
};

export function DisplayNameSection(props: TextFieldProps) {
  return (
    <EditableSection
      title="Display Name"
      editing={props.editing}
      onToggle={props.onToggle}
      value={props.stored || 'Not set'}>
      <TextInput
        style={shared.textInput}
        value={props.draft}
        onChangeText={props.onChangeDraft}
        placeholder="Your name"
      />
      <Text style={shared.helperText}>
        For anonymity, we recommend using only your first name and last initial.
      </Text>
      <SaveButton onPress={props.onSave} saving={props.saving} />
    </EditableSection>
  );
}

export function PhoneNumberSection(props: TextFieldProps) {
  return (
    <EditableSection
      title="Phone Number"
      editing={props.editing}
      onToggle={props.onToggle}
      value={props.stored ? formatPhoneNumber(props.stored) : 'Not set'}>
      <TextInput
        style={shared.textInput}
        value={props.draft}
        onChangeText={props.onChangeDraft}
        placeholder="Your phone number"
        keyboardType="phone-pad"
      />
      <Text style={shared.helperText}>
        This will be used for calls and text messages if you choose to share it.
      </Text>
      <SaveButton onPress={props.onSave} saving={props.saving} />
    </EditableSection>
  );
}

type SobrietyProps = {
  editing: boolean;
  onToggle: () => void;
  stored: string | null | undefined;
  onPickDate: () => void;
  onClear: () => void;
};

export function SobrietyDateSection(props: SobrietyProps) {
  const {stored} = props;
  return (
    <EditableSection
      title="Sobriety Date"
      editing={props.editing}
      onToggle={props.onToggle}
      value={stored ? formatSobrietyDateForDisplay(stored) : 'Not set'}>
      <TouchableOpacity
        style={styles.datePickerButton}
        onPress={props.onPickDate}>
        <Text style={styles.datePickerButtonText}>
          {stored
            ? formatSobrietyDateForDisplay(stored)
            : 'Select Sobriety Date'}
        </Text>
      </TouchableOpacity>
      <Text style={shared.helperText}>
        This is used for calculating sobriety time and for optional
        celebrations.
      </Text>
      <View style={styles.buttonRow}>
        {stored && (
          <TouchableOpacity
            style={[styles.button, styles.clearButton]}
            onPress={props.onClear}>
            <Text style={styles.clearButtonText}>Clear Date</Text>
          </TouchableOpacity>
        )}
      </View>
    </EditableSection>
  );
}

const styles = StyleSheet.create({
  datePickerButton: {
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#FAFAFA',
  },
  datePickerButtonText: {
    fontSize: 16,
    color: '#212121',
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 12,
  },
  button: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    marginLeft: 12,
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  clearButton: {
    backgroundColor: '#FFEBEE',
  },
  clearButtonText: {
    color: '#F44336',
    fontWeight: '600',
  },
});
