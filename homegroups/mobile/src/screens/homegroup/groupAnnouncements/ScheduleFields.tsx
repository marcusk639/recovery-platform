import React from 'react';
import {StyleSheet, Text, TouchableOpacity, View} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import type {CreateAnnouncementForm} from './useCreateAnnouncementForm';
import {modal} from './styles';

type Props = {form: CreateAnnouncementForm};

/** The "Schedule for later" toggle, its date and time buttons and pickers. */
export function ScheduleFields({form}: Props) {
  const {isScheduled, scheduledFor} = form;
  return (
    <>
      <TouchableOpacity style={styles.toggleRow} onPress={form.toggleScheduled}>
        <View
          style={[
            styles.scheduleCheckbox,
            isScheduled && modal.checkboxActive,
          ]}>
          {isScheduled && <Text style={modal.checkmark}>✓</Text>}
        </View>
        <Text style={styles.toggleLabel}>Schedule for later</Text>
      </TouchableOpacity>

      {isScheduled && (
        <View style={styles.schedulerContainer}>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={form.openDatePicker}>
            <Text style={styles.dateButtonLabel}>Date</Text>
            <Text style={styles.dateButtonValue}>
              {scheduledFor.toLocaleDateString()}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.dateButton}
            onPress={form.openTimePicker}>
            <Text style={styles.dateButtonLabel}>Time</Text>
            <Text style={styles.dateButtonValue}>
              {scheduledFor.toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {form.showDatePicker && (
        <DateTimePicker
          value={scheduledFor}
          mode="date"
          minimumDate={new Date()}
          onChange={(_, date) => form.pickDate(date)}
        />
      )}

      {form.showTimePicker && (
        <DateTimePicker
          value={scheduledFor}
          mode="time"
          onChange={(_, time) => form.pickTime(time)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  toggleLabel: {
    marginLeft: 8,
    fontSize: 14,
    color: '#333',
  },
  scheduleCheckbox: {
    width: 20,
    height: 20,
    borderWidth: 1,
    borderColor: '#999',
    borderRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  schedulerContainer: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  dateButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#DDD',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  dateButtonLabel: {
    fontSize: 11,
    color: '#888',
    marginBottom: 2,
  },
  dateButtonValue: {
    fontSize: 14,
    color: '#333',
    fontWeight: '500',
  },
});
