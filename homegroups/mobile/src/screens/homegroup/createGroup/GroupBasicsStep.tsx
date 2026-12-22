import React from 'react';
import {Text, TouchableOpacity, View} from 'react-native';
import {Input} from '../../../components/common/Input';
import {Button} from '../../../components/common/Button';
import DatePicker from '../../../components/common/DatePicker';
import type {FormErrors} from './createGroupRules';
import {styles} from './styles';
import type {GroupBasics} from './useGroupBasics';

const LISTED_TYPES = [
  {type: 'AA', label: 'Alcoholics Anonymous'},
  {type: 'NA', label: 'Narcotics Anonymous'},
  {type: 'Celebrate Recovery', label: 'Celebrate Recovery'},
];

type Props = {basics: GroupBasics; errors: FormErrors};

const TypeButton: React.FC<{
  label: string;
  selected: boolean;
  onPress: () => void;
}> = ({label, selected, onPress}) => (
  <TouchableOpacity
    style={[styles.typeButton, selected && styles.selectedTypeButton]}
    onPress={onPress}>
    <Text
      style={[
        styles.typeButtonText,
        selected && styles.selectedTypeButtonText,
      ]}>
      {label}
    </Text>
  </TouchableOpacity>
);

/** Step 1: name, description and group type. */
const GroupBasicsStep: React.FC<Props> = ({basics, errors}) => {
  const {groupType, showCustomTypeInput, foundedDate} = basics;
  return (
    <View style={styles.stepContainer}>
      <Text style={styles.stepTitle}>Group Information</Text>
      <Input
        label="Group Name"
        value={basics.groupName}
        onChangeText={basics.setGroupName}
        error={errors.groupName}
        placeholder="Enter group name"
        testID="create-group-name-input"
      />
      <Input
        label="Description"
        value={basics.groupDescription}
        onChangeText={basics.setGroupDescription}
        error={errors.groupDescription}
        placeholder="Enter group description"
        multiline
        numberOfLines={3}
        testID="create-group-description-input"
      />

      <View style={styles.groupTypeContainer}>
        <Text style={styles.sectionLabel}>Group Type</Text>
        {errors.groupType ? (
          <Text style={styles.errorText}>{errors.groupType}</Text>
        ) : null}

        <View style={styles.typeButtons}>
          {LISTED_TYPES.map(({type, label}) => (
            <TypeButton
              key={type}
              label={label}
              selected={groupType === type && !showCustomTypeInput}
              onPress={() => basics.selectGroupType(type)}
            />
          ))}
          <TypeButton
            label="Custom"
            selected={showCustomTypeInput}
            onPress={() => basics.selectGroupType('custom')}
          />
        </View>

        {showCustomTypeInput && (
          <View style={styles.customTypeContainer}>
            <Input
              label="Custom Group Type"
              value={basics.customType}
              onChangeText={basics.setCustomType}
              placeholder="Enter custom group type"
              containerStyle={styles.customTypeInput}
            />
            <View style={styles.buttonContainer}>
              <Button
                title="Save"
                onPress={basics.submitCustomType}
                size="small"
                style={styles.customTypeButton}
              />
            </View>
          </View>
        )}

        {groupType && !showCustomTypeInput && (
          <View style={styles.selectedTypeDisplay}>
            <Text style={styles.selectedTypeText}>Selected: {groupType}</Text>
          </View>
        )}
      </View>

      {/* Never shown: the founded date cannot be set. */}
      <DatePicker
        visible={false}
        onClose={() => {}}
        onSelect={date => basics.setFoundedDate(date?.toISOString() || '')}
        initialDate={foundedDate ? new Date(foundedDate) : undefined}
      />
    </View>
  );
};

export default GroupBasicsStep;
