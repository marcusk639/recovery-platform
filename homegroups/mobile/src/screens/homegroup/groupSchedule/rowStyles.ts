import {StyleSheet} from 'react-native';

/** Styles shared by the template and instance rows. */
export const rowStyles = StyleSheet.create({
  dateTimeContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingRight: 12,
    marginRight: 12,
    borderRightWidth: 1,
    borderRightColor: '#EEEEEE',
    minWidth: 80, // Ensure consistent width
  },
  dayText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#757575',
    marginBottom: 4,
  },
  timeText: {
    fontSize: 15,
    fontWeight: 'bold',
    color: '#2196F3',
  },
  detailsContainer: {
    flex: 1, // Take remaining space
  },
  meetingName: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#333',
    marginBottom: 4,
  },
  locationText: {
    fontSize: 14,
    color: '#666',
    marginBottom: 6,
  },
});
