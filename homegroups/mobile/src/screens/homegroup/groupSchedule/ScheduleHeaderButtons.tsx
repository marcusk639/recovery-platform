import React from 'react';
import {StyleSheet, TouchableOpacity, View} from 'react-native';
import Icon from '@react-native-vector-icons/material-design-icons/static';

type Props = {
  isAdmin: boolean;
  onExport: () => void;
  onOpenCalendar: () => void;
};

/** The header's right side: Meeting Guide export (admins) and calendar. */
export function ScheduleHeaderButtons({
  isAdmin,
  onExport,
  onOpenCalendar,
}: Props) {
  return (
    <View style={styles.row}>
      {isAdmin && (
        <TouchableOpacity
          onPress={onExport}
          style={styles.exportIconButton}
          accessibilityLabel="Export for meeting guide"
          accessibilityHint="Export meeting schedule as CSV for intergroup or district">
          <Icon name="export" size={22} color="#2196F3" />
        </TouchableOpacity>
      )}
      <TouchableOpacity
        onPress={onOpenCalendar}
        style={styles.calendarIconButton}
        accessibilityLabel="View calendar"
        accessibilityHint="Open the meeting calendar view">
        <Icon name="calendar-month" size={22} color="#2196F3" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', gap: 4},
  exportIconButton: {marginRight: 8, padding: 4},
  calendarIconButton: {marginRight: 16, padding: 4},
});
