import React from 'react';
import {ScrollView, Text, TouchableOpacity} from 'react-native';
import type {MeetingType} from '../../../types';
import {DAY_CHIPS, DAY_CHIP_TO_FILTER, TYPE_CHIPS} from './meetingFinderRules';
import {styles} from './styles';

interface TypeProps {
  selectedType: 'All' | MeetingType;
  onSelect: (type: 'All' | MeetingType) => void;
}

/** One chip per searchable meeting type, All first. */
export function TypeChipRow({selectedType, onSelect}: TypeProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.chipScroll}
      contentContainerStyle={styles.chipRow}>
      {TYPE_CHIPS.map(t => (
        <TouchableOpacity
          key={t}
          style={[styles.chip, selectedType === t && styles.chipActive]}
          onPress={() => onSelect(t)}
          testID={`type-chip-${t}`}>
          <Text
            style={[
              styles.chipText,
              selectedType === t && styles.chipTextActive,
            ]}>
            {t}
          </Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

interface DayProps {
  selectedDay: string | null;
  onSelect: (day: string | null) => void;
}

/** Today and the weekdays; pressing the active day clears it. */
export function DayChipRow({selectedDay, onSelect}: DayProps) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.chipScroll}
      contentContainerStyle={styles.chipRow}>
      {DAY_CHIPS.map(chip => {
        const filter = DAY_CHIP_TO_FILTER[chip] ?? null;
        const isActive = selectedDay === filter;
        return (
          <TouchableOpacity
            key={chip}
            style={[styles.chip, isActive && styles.chipActive]}
            onPress={() => onSelect(isActive ? null : filter)}
            testID={`day-chip-${chip}`}>
            <Text style={[styles.chipText, isActive && styles.chipTextActive]}>
              {chip}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}
