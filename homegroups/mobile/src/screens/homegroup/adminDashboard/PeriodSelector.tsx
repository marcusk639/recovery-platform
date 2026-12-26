import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import {PERIOD_LABELS, type Period} from './adminDashboardRules';
import {styles} from './styles';

type Props = {
  period: Period;
  onChange: (period: Period) => void;
};

/** The This Week / This Month / All Time buttons. */
export function PeriodSelector({period, onChange}: Props) {
  return (
    <View style={styles.periodSelectorContainer}>
      {(Object.keys(PERIOD_LABELS) as Period[]).map(p => (
        <TouchableOpacity
          key={p}
          style={[styles.periodButton, period === p && styles.periodButtonActive]}
          onPress={() => onChange(p)}
          testID={`dashboard-period-${p}`}>
          <Text
            style={[
              styles.periodButtonText,
              period === p && styles.periodButtonTextActive,
            ]}>
            {PERIOD_LABELS[p]}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}
