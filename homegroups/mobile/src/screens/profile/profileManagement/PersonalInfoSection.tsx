import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import {Button} from '../../../components/common/Button';
import {Input} from '../../../components/common/Input';
import {EditableField, SwitchRow} from './fieldRows';
import {
  ProfileSource,
  calculateSobrietyTime,
  formatDateForDisplay,
  formatPhoneNumber,
} from './profileManagementRules';
import {styles} from './styles';
import {PersonalInfoForm} from './usePersonalInfoForm';

type Props = {
  form: PersonalInfoForm;
  /** The stored document: shown while a field is not being edited. */
  userData: ProfileSource;
  loading: boolean;
};

/** Display name, phone number and recovery date, each with an editor. */
export function PersonalInfoSection({form, userData, loading}: Props) {
  const {name, phone, recoveryDate} = form;
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Personal Information</Text>

      <EditableField
        label="Display Name"
        editing={name.editing}
        onToggle={name.toggleEditing}>
        {name.editing ? (
          <View>
            <Input
              value={name.value}
              onChangeText={name.setValue}
              placeholder="Your name or nickname"
            />
            <SwitchRow
              label="Use first initial only"
              value={name.useInitialOnly}
              onValueChange={name.setUseInitialOnly}
              helper={
                'Only your first name and last initial will be shown to other users (e.g., "John S.")'
              }
            />
            <Button
              title="Save Name"
              onPress={name.save}
              loading={loading}
              disabled={loading || !name.value.trim()}
              size="small"
              style={styles.saveButton}
            />
          </View>
        ) : (
          <Text style={styles.fieldValue}>
            {userData?.displayName || 'Not set'}
          </Text>
        )}
      </EditableField>

      <EditableField
        label="Phone Number"
        editing={phone.editing}
        onToggle={phone.toggleEditing}>
        {phone.editing ? (
          <View>
            <Input
              value={phone.value}
              onChangeText={phone.setValue}
              placeholder="Your phone number"
              keyboardType="phone-pad"
            />
            <Text style={styles.helperText}>
              This will be used for calls and text messages if you choose to
              share it.
            </Text>
            <Button
              title="Save Phone Number"
              onPress={phone.save}
              loading={loading}
              disabled={loading}
              size="small"
              style={styles.saveButton}
            />
          </View>
        ) : (
          <Text style={styles.fieldValue}>
            {userData?.phoneNumber
              ? formatPhoneNumber(userData.phoneNumber)
              : 'Not set'}
          </Text>
        )}
      </EditableField>

      <EditableField
        label="Recovery Date"
        editing={recoveryDate.editing}
        onToggle={recoveryDate.toggleEditing}>
        {recoveryDate.editing ? (
          <View>
            <TouchableOpacity
              style={styles.datePickerButton}
              onPress={recoveryDate.openPicker}>
              <Text style={styles.datePickerButtonText}>
                {recoveryDate.value
                  ? formatDateForDisplay(recoveryDate.value)
                  : 'Select your recovery date'}
              </Text>
            </TouchableOpacity>
            <Text style={styles.helperText}>
              This is used for calculating sobriety time and for optional
              celebrations.
            </Text>
            <View style={styles.buttonRow}>
              {recoveryDate.value && (
                <Button
                  title="Clear Date"
                  variant="outline"
                  onPress={recoveryDate.clear}
                  size="small"
                  style={styles.clearButton}
                />
              )}
              <Button
                title="Save Date"
                onPress={recoveryDate.save}
                loading={loading}
                disabled={loading}
                size="small"
                style={styles.saveButton}
              />
            </View>
          </View>
        ) : (
          <View>
            <Text style={styles.fieldValue}>
              {userData?.sobrietyStartDate
                ? formatDateForDisplay(userData.sobrietyStartDate)
                : 'Not set'}
            </Text>
            {userData?.sobrietyStartDate && (
              <Text style={styles.sobrietyText}>
                {calculateSobrietyTime(userData.sobrietyStartDate)} of sobriety
              </Text>
            )}
          </View>
        )}
      </EditableField>
    </View>
  );
}
