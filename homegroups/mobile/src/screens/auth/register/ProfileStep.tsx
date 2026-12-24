import React from 'react';
import {Switch, Text, TouchableOpacity, View} from 'react-native';
import {Button} from '../../../components/common/Button';
import {Input} from '../../../components/common/Input';
import DatePicker from '../../../components/common/DatePicker';
import {formatDateForDisplay} from './registerRules';
import {styles} from './styles';
import type {RegisterFormState} from './useRegisterForm';

/** A labelled switch row, blue when on. */
function SwitchRow({
  label,
  value,
  onValueChange,
}: {
  label: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.switchContainer}>
      <Text style={styles.switchLabel}>{label}</Text>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{false: '#E0E0E0', true: '#90CAF9'}}
        thumbColor={value ? '#2196F3' : '#FFFFFF'}
      />
    </View>
  );
}

/** Step 2: display name, recovery date and privacy settings. */
export default function ProfileStep({form}: {form: RegisterFormState}) {
  const {values, errors} = form;
  const {recoveryDate} = values;
  return (
    <View>
      <Text style={styles.stepTitle}>Your Profile</Text>
      <Text style={styles.stepDescription}>
        We respect your anonymity. Only enter information you're comfortable
        sharing.
      </Text>

      <Input
        label="Display Name"
        value={values.displayName}
        onChangeText={text => form.setDisplayName(text)}
        placeholder="First name or nickname"
        error={errors.displayName}
        testID="register-displayname-input"
      />

      <SwitchRow
        label="Use first initial only"
        value={values.useInitialOnly}
        onValueChange={form.setUseInitialOnly}
      />
      <Text style={styles.helperText}>
        If enabled, only your first initial will be shown to other users (e.g.,
        "J.")
      </Text>

      <Text style={styles.sectionTitle}>Recovery Date (Optional)</Text>
      <TouchableOpacity
        style={styles.datePickerButton}
        onPress={() => form.setShowDatePicker(true)}
        testID="register-datepicker-button">
        <Text style={styles.datePickerButtonText}>
          {recoveryDate
            ? formatDateForDisplay(recoveryDate)
            : 'Select your recovery date'}
        </Text>
      </TouchableOpacity>
      <Text style={styles.helperText}>
        This is used only for calculating sobriety time and optional
        celebrations.
      </Text>

      <DatePicker
        visible={form.showDatePicker}
        onClose={() => form.setShowDatePicker(false)}
        onSelect={form.handleDateSelect}
        initialDate={recoveryDate ? new Date(recoveryDate) : new Date()}
        maxDate={new Date()} // Can't select future dates
      />

      <Text style={styles.sectionTitle}>Privacy Settings</Text>

      <SwitchRow
        label="Share recovery date with groups"
        value={values.showRecoveryDate}
        onValueChange={form.setShowRecoveryDate}
      />
      <Text style={styles.helperText}>
        Allow your recovery date to be visible to members of your home groups.
      </Text>

      <SwitchRow
        label="Allow direct messages"
        value={values.allowDirectMessages}
        onValueChange={form.setAllowDirectMessages}
      />
      <Text style={styles.helperText}>
        Allow other members to send you private messages. You can change this
        later.
      </Text>

      <View style={styles.buttonsContainer}>
        <Button
          title="Back"
          variant="outline"
          onPress={form.prevStep}
          style={styles.backButton}
        />
        <Button
          title="Continue"
          onPress={form.nextStep}
          style={styles.continueButton}
          testID="register-continue-button"
        />
      </View>
    </View>
  );
}
