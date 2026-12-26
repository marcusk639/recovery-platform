import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {GranularityType} from './treasuryTrendsRules';
import {styles} from './styles';

type Props = {
  granularity: GranularityType;
  periods: number;
  onGranularityChange: (gran: GranularityType) => void;
  onPeriodsChange: (delta: number) => void;
};

/** The Monthly/Quarterly toggle and the "Last N" period stepper. */
const TrendsControls: React.FC<Props> = ({
  granularity,
  periods,
  onGranularityChange,
  onPeriodsChange,
}) => (
  <View style={styles.controlsRow}>
    <View style={styles.granularityToggle}>
      {(['monthly', 'quarterly'] as GranularityType[]).map(g => (
        <TouchableOpacity
          key={g}
          style={[styles.granBtn, granularity === g && styles.granBtnActive]}
          onPress={() => onGranularityChange(g)}
          testID={`treasury-gran-${g}`}>
          <Text
            style={[
              styles.granBtnText,
              granularity === g && styles.granBtnTextActive,
            ]}>
            {g === 'monthly' ? 'Monthly' : 'Quarterly'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
    <View style={styles.periodStepper}>
      <TouchableOpacity
        style={styles.stepperBtn}
        onPress={() => onPeriodsChange(-1)}>
        <Icon name="chevron-left" size={18} color="#424242" />
      </TouchableOpacity>
      <Text style={styles.stepperText}>Last {periods}</Text>
      <TouchableOpacity
        style={styles.stepperBtn}
        onPress={() => onPeriodsChange(1)}>
        <Icon name="chevron-right" size={18} color="#424242" />
      </TouchableOpacity>
    </View>
  </View>
);

export default TrendsControls;
