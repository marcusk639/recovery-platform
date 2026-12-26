import React from 'react';
import {View, Text, TouchableOpacity} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import {format} from 'date-fns';

import {isNextMonthDisabled} from './treasuryReportRules';
import {styles} from './styles';

interface MonthHeaderProps {
  selectedDate: Date;
  onPrevious: () => void;
  onNext: () => void;
}

/** The selected month between previous and next arrows. */
export const MonthHeader: React.FC<MonthHeaderProps> = ({
  selectedDate,
  onPrevious,
  onNext,
}) => (
  <View style={styles.headerContainer}>
    <View style={styles.monthSelector}>
      <TouchableOpacity style={styles.monthNavButton} onPress={onPrevious}>
        <Icon name="chevron-left" size={28} color="#1976D2" />
      </TouchableOpacity>

      <View style={styles.monthDisplay}>
        <Text style={styles.monthText}>
          {format(selectedDate, 'MMMM yyyy')}
        </Text>
      </View>

      <TouchableOpacity
        style={styles.monthNavButton}
        onPress={onNext}
        disabled={isNextMonthDisabled(selectedDate, new Date())}>
        <Icon
          name="chevron-right"
          size={28}
          color={
            isNextMonthDisabled(selectedDate, new Date())
              ? '#E0E0E0'
              : '#1976D2'
          }
        />
      </TouchableOpacity>
    </View>
  </View>
);
