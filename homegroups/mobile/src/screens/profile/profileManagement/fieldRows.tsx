import React from 'react';
import {Switch, Text, TouchableOpacity, View} from 'react-native';
import {styles} from './styles';

const TRACK_COLOR = {false: '#E0E0E0', true: '#90CAF9'};

/** A labelled switch with its helper text below it. */
export function SwitchRow({
  label,
  value,
  onValueChange,
  helper,
}: {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  helper: string;
}) {
  return (
    <>
      <View style={styles.switchContainer}>
        <Text style={styles.switchLabel}>{label}</Text>
        <Switch
          value={value}
          onValueChange={onValueChange}
          trackColor={TRACK_COLOR}
          thumbColor={value ? '#2196F3' : '#FFFFFF'}
        />
      </View>
      <Text style={styles.helperText}>{helper}</Text>
    </>
  );
}

/** A Personal Information field: label, Edit/Cancel, then its body. */
export function EditableField({
  label,
  editing,
  onToggle,
  children,
}: {
  label: string;
  editing: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.fieldContainer}>
      <View style={styles.fieldLabelContainer}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <TouchableOpacity onPress={onToggle} style={styles.editButton}>
          <Text style={styles.editButtonText}>
            {editing ? 'Cancel' : 'Edit'}
          </Text>
        </TouchableOpacity>
      </View>
      {children}
    </View>
  );
}

/** A tappable row with a trailing arrow (Data & Privacy, legal links). */
export function LinkRow({
  label,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <TouchableOpacity
      style={styles.securityOption}
      disabled={disabled}
      onPress={onPress}>
      <Text
        style={
          danger
            ? [styles.securityOptionText, styles.deleteText]
            : styles.securityOptionText
        }>
        {label}
      </Text>
      <Text style={styles.securityOptionArrow}>→</Text>
    </TouchableOpacity>
  );
}
