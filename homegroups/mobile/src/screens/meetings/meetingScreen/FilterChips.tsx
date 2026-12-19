import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';

type FormatToggleProps = {
  label: string;
  active: boolean;
  /** Both formats are off: outline in red. */
  warn: boolean;
  onPress: () => void;
  testID: string;
};

export function FormatToggle(props: FormatToggleProps) {
  const {active, warn} = props;
  return (
    <TouchableOpacity
      style={[
        styles.typeFilterButton,
        active && styles.typeFilterActive,
        warn && styles.typeFilterInactive,
      ]}
      onPress={props.onPress}
      testID={props.testID}>
      <Text
        style={[styles.typeFilterText, active && styles.typeFilterActiveText]}>
        {props.label}
      </Text>
    </TouchableOpacity>
  );
}

type ChipRowProps = {
  options: string[];
  isActive: (option: string) => boolean;
  onPress: (option: string) => void;
  testID: (option: string) => string;
};

export function FilterChipRow({
  options,
  isActive,
  onPress,
  testID,
}: ChipRowProps) {
  return (
    <View style={styles.chipContainer}>
      {options.map(option => (
        <TouchableOpacity
          key={option}
          style={[
            styles.chipButton,
            isActive(option) && styles.chipButtonActive,
          ]}
          onPress={() => onPress(option)}
          testID={testID(option)}>
          <Text
            style={[
              styles.chipText,
              isActive(option) && styles.chipTextActive,
            ]}>
            {option}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  typeFilterButton: {
    flex: 1,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: '#BDBDBD',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  typeFilterActive: {
    backgroundColor: '#E3F2FD',
    borderColor: '#2196F3',
  },
  typeFilterText: {
    fontSize: 14,
    color: '#616161',
    fontWeight: '500',
  },
  typeFilterActiveText: {
    color: '#1E88E5',
    fontWeight: '600',
  },
  typeFilterInactive: {
    borderColor: '#E57373',
  },
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 16,
    gap: 8, // Add gap between chips
  },
  chipButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: '#F0F0F0',
    borderWidth: 1,
    borderColor: '#E0E0E0',
  },
  chipButtonActive: {
    backgroundColor: '#E3F2FD',
    borderColor: '#2196F3',
  },
  chipText: {
    fontSize: 14,
    color: '#616161',
  },
  chipTextActive: {
    color: '#1E88E5',
    fontWeight: '600',
  },
});
