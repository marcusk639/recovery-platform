import React from 'react';
import {View, Text, TouchableOpacity, Platform} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';
import DateTimePicker from '@react-native-community/datetimepicker';
import moment from 'moment';
import {styles} from './styles';

type Props = {
  scheduledAt: Date;
  showDatePicker: boolean;
  showTimePicker: boolean;
  onOpenDate: () => void;
  onOpenTime: () => void;
  onDateChange: (event: unknown, selectedDate?: Date) => void;
  onTimeChange: (event: unknown, selectedTime?: Date) => void;
};

/** The date and time buttons (local time) and their native pickers. */
const DateTimeSection: React.FC<Props> = ({
  scheduledAt,
  showDatePicker,
  showTimePicker,
  onOpenDate,
  onOpenTime,
  onDateChange,
  onTimeChange,
}) => (
  <>
    <Text style={styles.sectionTitle}>Date & Time</Text>
    <View style={styles.row}>
      <TouchableOpacity style={styles.dateTimeButton} onPress={onOpenDate}>
        <Icon name="calendar" size={20} color="#2196F3" />
        <Text style={styles.dateTimeText}>
          {moment(scheduledAt).format('MMM D, YYYY')}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity style={styles.dateTimeButton} onPress={onOpenTime}>
        <Icon name="clock-outline" size={20} color="#2196F3" />
        <Text style={styles.dateTimeText}>
          {moment(scheduledAt).format('h:mm A')}
        </Text>
      </TouchableOpacity>
    </View>

    {showDatePicker && (
      <DateTimePicker
        value={scheduledAt}
        mode="date"
        display={Platform.OS === 'ios' ? 'spinner' : 'default'}
        onChange={onDateChange}
        minimumDate={new Date()}
      />
    )}
    {showTimePicker && (
      <DateTimePicker
        value={scheduledAt}
        mode="time"
        display={Platform.OS === 'ios' ? 'spinner' : 'default'}
        onChange={onTimeChange}
      />
    )}
  </>
);

export default DateTimeSection;
