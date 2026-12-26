import moment from 'moment';
import type {Location, Meeting, MeetingType} from '../../../types';

export function getTodayDayName(): string {
  return [
    'sunday',
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
  ][new Date().getDay()];
}

// Day abbreviation chips
export const DAY_CHIPS = [
  'Today',
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
];
// "Today" is the device's local weekday when this module loads.
export const DAY_CHIP_TO_FILTER: Record<string, string | null> = {
  Today: getTodayDayName(),
  Sun: 'sunday',
  Mon: 'monday',
  Tue: 'tuesday',
  Wed: 'wednesday',
  Thu: 'thursday',
  Fri: 'friday',
  Sat: 'saturday',
};

// Religious and Al-Anon stay valid MeetingTypes but have no chip:
// findMeetings has no data source for them.
export const TYPE_CHIPS: ('All' | MeetingType)[] = [
  'All',
  'AA',
  'NA',
  'Celebrate Recovery',
  'IOP',
];

export type ViewMode = 'list' | 'map';

/** "Monday at 7:00 PM", the time alone with no day, "Time TBD" with no time. */
export function formatDayAndTime(meeting: Meeting): string {
  const day = meeting.day
    ? meeting.day.charAt(0).toUpperCase() + meeting.day.slice(1)
    : '';
  const time = meeting.time
    ? moment(meeting.time, ['HH:mm', 'HH:mm:ss', 'h:mm A']).format('h:mm A')
    : 'Time TBD';
  return day ? `${day} at ${time}` : time;
}

/** "Online", the address over "City, ST", or "Address TBD". */
export function formatAddress(meeting: Meeting): string {
  if (meeting.online) {
    return 'Online';
  }
  const parts = [meeting.city, meeting.state].filter(Boolean);
  return (
    (
      (meeting.address || meeting.street || '') +
      (parts.length ? `\n${parts.join(', ')}` : '')
    ).trim() || 'Address TBD'
  );
}

/**
 * Great-circle miles from the search origin, to one decimal ("6.9 mi"); ''
 * with no origin or a falsy coordinate.
 */
export function calculateDistance(
  meeting: Meeting,
  searchLocation: Location | null,
): string {
  if (!searchLocation || !meeting.lat || !meeting.lng) {
    return '';
  }
  const R = 3958.8;
  const dLat = ((meeting.lat - searchLocation.lat) * Math.PI) / 180;
  const dLon = ((meeting.lng - searchLocation.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((searchLocation.lat * Math.PI) / 180) *
      Math.cos((meeting.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return (R * c).toFixed(1) + ' mi';
}
