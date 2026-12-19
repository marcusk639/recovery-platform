import React from 'react';
import {Alert, StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import {
  SUGGESTED_AMOUNTS,
  isSuggestedAmount,
  parseCustomAmount,
} from './groupDonationRules';

type Props = {
  selected: number;
  onSelect: (amount: number) => void;
};

/** Preset amounts plus "Other", which prompts for whole dollars. */
export function AmountChips({selected, onSelect}: Props) {
  const isCustom = !isSuggestedAmount(selected);

  // Alert.prompt is iOS-only; on Android this press does nothing.
  const promptCustomAmount = () => {
    Alert.prompt(
      'Custom Amount',
      'Enter donation amount',
      [
        {text: 'Cancel', style: 'cancel'},
        {
          text: 'OK',
          onPress: (value?: string) => {
            const num = parseCustomAmount(value);
            if (num !== null) {
              onSelect(num);
            }
          },
        },
      ],
      'plain-text',
      selected.toString(),
      'number-pad',
    );
  };

  return (
    <View style={styles.amountChipsContainer}>
      {SUGGESTED_AMOUNTS.map(amt => (
        <TouchableOpacity
          key={amt}
          style={[
            styles.amountChip,
            selected === amt && styles.amountChipSelected,
          ]}
          onPress={() => onSelect(amt)}>
          <Text
            style={[
              styles.amountChipText,
              selected === amt && styles.amountChipTextSelected,
            ]}>
            ${amt}
          </Text>
        </TouchableOpacity>
      ))}
      <TouchableOpacity
        style={[
          styles.amountChip,
          styles.amountChipCustom,
          isCustom && styles.amountChipSelected,
        ]}
        onPress={promptCustomAmount}>
        <Text
          style={[
            styles.amountChipText,
            isCustom && styles.amountChipTextSelected,
          ]}>
          {isCustom ? `$${selected}` : 'Other'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  amountChipsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 8,
  },
  amountChip: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 24,
    backgroundColor: '#F5F5F5',
    borderWidth: 2,
    borderColor: '#E0E0E0',
  },
  amountChipSelected: {
    backgroundColor: '#E3F2FD',
    borderColor: '#2196F3',
  },
  amountChipCustom: {
    paddingHorizontal: 16,
  },
  amountChipText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#616161',
  },
  amountChipTextSelected: {
    color: '#2196F3',
  },
});
