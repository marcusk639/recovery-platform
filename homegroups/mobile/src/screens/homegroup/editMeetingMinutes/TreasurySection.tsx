import React from 'react';
import {View, Text, TextInput} from 'react-native';
import type {MinutesForm} from './useMinutesForm';
import {styles} from './styles';

/** The treasury report amounts (as typed text) and notes. */
const TreasurySection: React.FC<{form: MinutesForm}> = ({form}) => {
  const {
    openingBalance,
    collection7th,
    expenses,
    closingBalance,
    prudentReserve,
    treasuryNotes,
  } = form.values;
  const {
    setOpeningBalance,
    setCollection7th,
    setExpenses,
    setClosingBalance,
    setPrudentReserve,
    setTreasuryNotes,
  } = form;

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>Treasury Report</Text>
      {[
        ['Opening Balance', openingBalance, setOpeningBalance],
        ['7th Tradition', collection7th, setCollection7th],
        ['Expenses', expenses, setExpenses],
        ['Closing Balance', closingBalance, setClosingBalance],
        ['Prudent Reserve', prudentReserve, setPrudentReserve],
      ].map(([label, value, setter]) => (
        <View key={label as string}>
          <Text style={styles.fieldLabel}>{label as string}</Text>
          <TextInput
            style={styles.textInput}
            value={value as string}
            onChangeText={setter as (v: string) => void}
            keyboardType="decimal-pad"
            placeholder="0.00"
            placeholderTextColor="#9E9E9E"
          />
        </View>
      ))}
      <Text style={styles.fieldLabel}>Notes</Text>
      <TextInput
        style={[styles.textInput, styles.textAreaInput]}
        value={treasuryNotes}
        onChangeText={setTreasuryNotes}
        placeholder="Optional notes..."
        placeholderTextColor="#9E9E9E"
        multiline
      />
    </View>
  );
};

export default TreasurySection;
